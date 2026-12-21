import assert from "node:assert/strict";
import { test } from "node:test";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";

// Synthetic credentials are set before loading auth modules and never access MongoDB or SMTP.
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET_KEY = "test-access-secret-only";
process.env.JWT_REFRESH_SECRET_KEY = "test-refresh-secret-only";
const token = await import("../src/utils/generate-token.js");
const { registerSchema, loginSchema, verifyOtpSchema } = await import("../src/validators/auth.validator.js");
const { completeProfileValidator } = await import("../src/validators/complete-profile.validator.js");
const { default: User } = await import("../src/models/user.model.js");
const { refreshSession, logoutUserService, resetPasswordService, verifyOtpService } = await import("../src/services/auth.service.js");
const { default: Otp } = await import("../src/models/otp.model.js");
const { authMiddleware } = await import("../src/middlewares/auth.middleware.js");
const { findGoogleUser } = await import("../src/config/passport.js");

const user = { _id: "0123456789abcdef01234567", email: "student@example.test", role: "student", sid: "test-session" };
const signup = { userName: " Student ", email: " STUDENT@example.test ", password: "safe-password", confirmPassword: "safe-password", course: [user._id], role: "Student" };

test("registration canonicalizes identity and prevents admin assignment", () => {
  const parsed = registerSchema.parse(signup);
  assert.equal(parsed.email, user.email);
  assert.equal(parsed.userName, "student");
  assert.equal(parsed.role, "student");
  assert.equal(registerSchema.safeParse({ ...signup, role: "admin" }).success, false);
  assert.equal(registerSchema.safeParse({ ...signup, course: ["invalid"] }).success, false);
  assert.equal(registerSchema.safeParse({ ...signup, password: "a".repeat(73), confirmPassword: "a".repeat(73) }).success, false);
  assert.equal(completeProfileValidator.safeParse({ ...signup, role: "ADMIN" }).success, false);
  assert.equal(loginSchema.safeParse({ email: { $ne: "" }, password: "safe-password" }).success, false);
  assert.equal(verifyOtpSchema.safeParse({ email: user.email, otp: 123456 }).success, false);
});

test("JWT token kinds are isolated and refresh tokens are unique", () => {
  const access = token.generateAccessToken(user);
  const refresh = token.generateRefreshToken(user);
  assert.equal(token.getUserFromAccessToken(access).sid, user.sid);
  assert.equal(token.getUserFromRefreshToken(refresh).sid, user.sid);
  assert.notEqual(refresh, token.generateRefreshToken(user));
  assert.throws(() => token.getUserFromAccessToken(refresh), { statusCode: 401 });
  assert.throws(() => token.getUserFromRefreshToken(access), { statusCode: 401 });
  assert.throws(() => token.getUserFromAccessToken(jwt.sign({ _id: user._id, sid: user.sid, tokenUse: "access" }, process.env.JWT_ACCESS_SECRET_KEY, { expiresIn: -1 })), { statusCode: 401 });
  assert.throws(() => token.getUserFromAccessToken(jwt.sign({ _id: user._id }, process.env.JWT_ACCESS_SECRET_KEY, { expiresIn: 60 })), { statusCode: 401 });
});

test("refresh atomically rotates the stored token; replay cannot revoke its replacement", async t => {
  const refresh = token.generateRefreshToken(user);
  let storedHash = token.hashToken(refresh);
  t.mock.method(User, "findOne", async (filter: any) => filter.refreshToken === storedHash ? user : null);
  const update = t.mock.method(User, "updateOne", async (filter: any, changes: any) => {
    if (filter.refreshToken !== storedHash) return { modifiedCount: 0 };
    storedHash = changes.$set.refreshToken;
    return { modifiedCount: 1 };
  });
  const results = await Promise.allSettled([refreshSession(refresh), refreshSession(refresh)]);
  const successful = results.filter(result => result.status === "fulfilled");
  assert.equal(successful.length, 1);
  const replacement = successful[0].value.refreshToken;
  assert.notEqual(replacement, refresh);
  assert.equal(storedHash, token.hashToken(replacement));
  await assert.rejects(refreshSession(refresh), { statusCode: 401 });
  assert.equal(update.mock.callCount(), 2);
  assert.equal(storedHash, token.hashToken(replacement));
});

test("guard requires an active verified session and uses the current database role", async t => {
  const access = token.generateAccessToken({ ...user, role: "admin" });
  let active = true;
  t.mock.method(User, "findOne", async (filter: any) => {
    assert.equal(filter.isUserVerified, true);
    assert.equal(filter.authSessionId, user.sid);
    return active ? user : null;
  });
  const req: any = { headers: { authorization: `Bearer ${access}` }, cookies: {} };
  let error: any;
  await authMiddleware(req, {} as any, e => { error = e; });
  assert.equal(error, undefined);
  assert.equal(req.user.role, "student");
  active = false;
  await authMiddleware(req, {} as any, e => { error = e; });
  assert.equal(error.statusCode, 401);
});

test("logout revokes the cookie session without needing a valid access token", async t => {
  const refresh = token.generateRefreshToken(user);
  const update = t.mock.method(User, "updateOne", async (filter: any, changes: any) => {
    assert.equal(filter.authSessionId, user.sid);
    assert.equal(filter.refreshToken, token.hashToken(refresh));
    assert.deepEqual(changes.$unset, { refreshToken: "", authSessionId: "" });
    return { modifiedCount: 1 };
  });
  await logoutUserService({ refreshToken: refresh, accessToken: "expired" });
  assert.equal(update.mock.callCount(), 1);
  await logoutUserService({});
  assert.equal(update.mock.callCount(), 1);
});

test("password reset consumes the token and revokes the session in one update", async t => {
  const value = "a".repeat(64);
  let used = false;
  t.mock.method(User, "updateOne", async (filter: any, changes: any) => {
    assert.equal(filter.resetToken, token.hashToken(value));
    assert.ok(filter.resetTokenExpires.$gt instanceof Date);
    assert.ok(changes.$set.password.startsWith("$2"));
    assert.deepEqual(changes.$unset, { resetToken: "", resetTokenExpires: "", refreshToken: "", authSessionId: "" });
    if (used) return { modifiedCount: 0 };
    used = true;
    return { modifiedCount: 1 };
  });
  await resetPasswordService(value, "new-password");
  await assert.rejects(resetPasswordService(value, "new-password"), { statusCode: 400 });
});

test("OTP verification reserves guesses atomically and rejects further guesses after the cap", async t => {
  let attempts = 0;
  const otpHash = await bcrypt.hash("123456", 4);
  t.mock.method(Otp, "findOneAndUpdate", async (filter: any, changes: any, options: any) => {
    assert.equal(filter.email, user.email);
    assert.equal(filter.$or[0].attempts.$lt, 5);
    assert.equal(changes.$inc.attempts, 1);
    assert.equal(options.timestamps, false);
    if (attempts >= 5) return null;
    attempts++;
    return { otpHash };
  });
  for (let i = 0; i < 5; i++) await assert.rejects(verifyOtpService(user.email, "000000"), { statusCode: 400 });
  await assert.rejects(verifyOtpService(user.email, "123456"), { statusCode: 400 });
  assert.equal(attempts, 5);
});

test("Google identity lookup rejects unverified email and email-only account linking", async t => {
  const lookup = t.mock.method(User, "findOne", async () => null);
  t.mock.method(User, "exists", async () => ({ _id: user._id }));
  const profile: any = { id: "google-subject", emails: [{ value: user.email, verified: false }] };
  assert.equal(await findGoogleUser(profile), null);
  assert.equal(lookup.mock.callCount(), 0);
  profile.emails[0].verified = true;
  assert.equal(await findGoogleUser(profile), null);
  assert.equal(lookup.mock.callCount(), 1);
});
