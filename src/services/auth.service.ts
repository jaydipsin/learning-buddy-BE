import bcrypt from "bcrypt";
import crypto from "crypto";
import User, { IUser } from "../models/user.model.js";
import Course from "../models/course.model.js";
import Otp from "../models/otp.model.js";
import { ApiError } from "../utils/ApiError.js";
import {
  ILoginRequest,
  ILogoutParams,
  IRegisterRequest,
} from "../validators/auth.validator.js";
import { IAuthResponse, IUserProfile } from "../types/auth.interface.js";
import { LoginMetadata } from "../types/global.types.js";
import {
  generateAccessToken,
  generateRefreshToken,
  generateResetPasswordToken,
  getUserFromAccessToken,
  getUserFromRefreshToken,
  hashToken,
} from "../utils/generate-token.js";
import { sendOtpEmail, sendPasswordResetEmail } from "./email.service.js";
import { studyStreak } from "./streak.service.js";
import {
  buildOtpVerificationEmailHtml,
  buildPasswordResetEmailHtml,
  OTP_VERIFICATION_EMAIL_SUBJECT,
  PASSWORD_RESET_EMAIL_SUBJECT,
} from "../constants.js";
import { clientUrl } from "../helper/cookie-config.js";

const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_DELAY = 60_000;
const dummyPasswordHash = bcrypt.hashSync(
  crypto.randomBytes(32).toString("hex"),
  10,
);
const invalidCredentials = () => new ApiError("Invalid email or password", 401);
const invalidRefresh = () =>
  new ApiError("Invalid or expired refresh token", 401);
const invalidOtp = () =>
  new ApiError(
    "Invalid, expired or exhausted OTP. Sign in again to request a new code.",
    400,
  );

export const authProfile = (user: IUser): IUserProfile => ({
  _id: user._id,
  email: user.email,
  userName: user.userName,
  course: user.course,
  activeCourse: user.activeCourse,
  streak: studyStreak(user).days,
  role: user.role,
  isUserVerified: user.isUserVerified,
  isPremium: user.isPremium,
});

const isPasswordHash = (value?: string) =>
  typeof value === "string" && /^\$2[aby]\$\d{2}\$/.test(value);

const sessionTokens = (user: IUser, sid: string) => {
  const claims = { _id: user._id, email: user.email, role: user.role, sid };
  return {
    accessToken: generateAccessToken(claims),
    refreshToken: generateRefreshToken(claims),
  };
};

// One active session per account, matching the existing single refresh-token model.
export const createSession = async (
  user: IUser,
  conditions: Record<string, unknown> = {},
) => {
  const sid = crypto.randomUUID();
  const tokens = sessionTokens(user, sid);
  const updated = await User.findOneAndUpdate(
    { _id: user._id, isUserVerified: true, ...conditions },
    {
      $set: {
        authSessionId: sid,
        refreshToken: hashToken(tokens.refreshToken),
      },
    },
    { new: true },
  );
  if (!updated) throw invalidCredentials();
  return { ...tokens, userData: authProfile(updated) };
};

export const refreshSession = async (refreshToken?: string) => {
  if (!refreshToken) throw invalidRefresh();
  const claims = getUserFromRefreshToken(refreshToken);
  const filter = {
    _id: claims._id,
    authSessionId: claims.sid,
    refreshToken: hashToken(refreshToken),
    isUserVerified: true,
  };
  const user = await User.findOne(filter);
  if (!user) throw invalidRefresh();
  const tokens = sessionTokens(user, claims.sid);
  const replacement = await User.updateOne(filter, {
    $set: { refreshToken: hashToken(tokens.refreshToken) },
  });
  if (replacement.modifiedCount !== 1) throw invalidRefresh();
  return tokens;
};

export const registerUserService = async (
  data: IRegisterRequest,
): Promise<Partial<IAuthResponse>> => {
  const existing = await User.findOne({
    $or: [{ email: data.email }, { userName: data.userName }],
  }).select("+password");
  if (existing) {
    if (
      existing.email === data.email &&
      !existing.isUserVerified &&
      isPasswordHash(existing.password) &&
      (await bcrypt.compare(data.password, existing.password))
    ) {
      await generateOtpService(existing.email);
      return {
        message: "Account awaits verification",
        userData: authProfile(existing),
      };
    }
    throw new ApiError("Account already exists", 409);
  }
  const courseIds = [...new Set(data.course)];
  const courses = await Course.find({ _id: { $in: courseIds } }).select("_id");
  if (courses.length !== courseIds.length)
    throw new ApiError("Select valid courses", 400);
  const user = await User.create({
    userName: data.userName,
    email: data.email,
    password: await bcrypt.hash(data.password, 10),
    course: courseIds,
    activeCourse: courseIds[0],
    role: "student",
    isUserVerified: false,
  });
  await generateOtpService(user.email);
  return { message: "User created successfully", userData: authProfile(user) };
};

export const loginUserService = async (
  data: ILoginRequest,
  _metadata?: LoginMetadata,
): Promise<IAuthResponse> => {
  const user = await User.findOne({ email: data.email }).select("+password");
  const hasPassword = isPasswordHash(user?.password);
  const valid = await bcrypt.compare(
    data.password,
    hasPassword ? user.password : dummyPasswordHash,
  );
  if (!user || !hasPassword || !valid) throw invalidCredentials();
  if (!user.isUserVerified) {
    await generateOtpService(user.email);
    return {
      accessToken: null,
      userData: authProfile(user),
      message: "Please verify your email address using the OTP.",
    };
  }
  const session = await createSession(user, { password: user.password });
  return { ...session, message: "User logged in successfully" };
};

export const generateOtpService = async (email: string) => {
  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, 10);
  const now = new Date();
  try {
    await Otp.findOneAndUpdate(
      {
        email,
        $or: [
          { updatedAt: { $lte: new Date(now.getTime() - OTP_RESEND_DELAY) } },
          { expiresAt: { $lte: now } },
        ],
      },
      {
        $set: {
          otpHash,
          expiresAt: new Date(now.getTime() + 5 * 60_000),
          attempts: 0,
        },
      },
      { upsert: true, new: true },
    );
  } catch (error) {
    // Existing fresh record: a concurrent request or resend within the cooldown.
    if (error?.code === 11000) return;
    throw error;
  }
  try {
    await sendOtpEmail(email, OTP_VERIFICATION_EMAIL_SUBJECT, {
      html: buildOtpVerificationEmailHtml({ otp }),
    });
  } catch {
    await Otp.deleteOne({ email, otpHash });
    throw new ApiError(
      "Could not send verification email. Please sign in and try again.",
      503,
    );
  }
};

export const verifyOtpService = async (email: string, otp: string) => {
  // Atomically reserve a guess before comparing so concurrent requests cannot bypass the cap.
  const record = await Otp.findOneAndUpdate(
    {
      email,
      expiresAt: { $gt: new Date() },
      $or: [
        { attempts: { $lt: OTP_MAX_ATTEMPTS } },
        { attempts: { $exists: false } },
      ],
    },
    { $inc: { attempts: 1 } },
    { new: true, timestamps: false },
  );
  if (!record || !(await bcrypt.compare(otp, record.otpHash)))
    throw invalidOtp();
  const consumed = await Otp.findOneAndDelete({
    _id: record._id,
    otpHash: record.otpHash,
    expiresAt: { $gt: new Date() },
  });
  if (!consumed) throw invalidOtp();
  const user = await User.findOneAndUpdate(
    { email, isUserVerified: false },
    { $set: { isUserVerified: true } },
    { new: true },
  );
  if (!user) throw invalidOtp();
  return {
    ...(await createSession(user)),
    message: "OTP verified successfully",
  };
};

export const resendOtpService = async (email: string) => {
  if (await User.exists({ email, isUserVerified: false })) {
    try {
      await generateOtpService(email);
    } catch {
      console.error("OTP resend email delivery failed");
    }
  }
  return {
    message:
      "If the account needs verification, a code has been sent. Please check your email.",
  };
};

const resetResponse = {
  message:
    "If an account with that email exists, a password reset link has been sent.",
};

export const forgotPasswordService = async (email: string) => {
  const user = await User.findOne({ email, isUserVerified: true }).select(
    "+password",
  );
  if (!user || !isPasswordHash(user.password)) return resetResponse;
  const { token, hashedToken, resetTokenExpiresTime } =
    generateResetPasswordToken(user);
  // A live reset token is retained to prevent repeated mail and link invalidation.
  const updated = await User.updateOne(
    {
      _id: user._id,
      password: user.password,
      $or: [
        { resetTokenExpires: { $lte: new Date() } },
        { resetTokenExpires: null },
      ],
    },
    {
      $set: {
        resetToken: hashedToken,
        resetTokenExpires: resetTokenExpiresTime,
      },
    },
  );
  if (updated.modifiedCount !== 1) return resetResponse;
  const resetUrl = new URL("/reset-password", clientUrl);
  resetUrl.searchParams.set("token", token);
  try {
    await sendPasswordResetEmail(user.email, PASSWORD_RESET_EMAIL_SUBJECT, {
      html: buildPasswordResetEmailHtml({ resetUrl: resetUrl.toString() }),
    });
  } catch {
    await User.updateOne(
      { _id: user._id, resetToken: hashedToken },
      { $unset: { resetToken: "", resetTokenExpires: "" } },
    );
    console.error("Password reset email delivery failed");
  }
  return resetResponse;
};

export const resetPasswordService = async (
  token: string,
  newPassword: string,
) => {
  if (!/^[a-f\d]{64}$/i.test(token))
    throw new ApiError("Invalid or expired reset token", 400);
  const password = await bcrypt.hash(newPassword, 10);
  const result = await User.updateOne(
    {
      resetToken: hashToken(token),
      resetTokenExpires: { $gt: new Date() },
      isUserVerified: true,
    },
    {
      $set: { password },
      $unset: {
        resetToken: "",
        resetTokenExpires: "",
        refreshToken: "",
        authSessionId: "",
      },
    },
  );
  if (result.modifiedCount !== 1)
    throw new ApiError("Invalid or expired reset token", 400);
  return { message: "Password reset successful" };
};

export const logoutUserService = async ({
  refreshToken,
  accessToken,
}: ILogoutParams) => {
  // A valid current refresh cookie can revoke the session even when the access token expired.
  let refreshClaims;
  let accessClaims;
  try {
    if (refreshToken) refreshClaims = getUserFromRefreshToken(refreshToken);
  } catch {}
  try {
    if (accessToken) accessClaims = getUserFromAccessToken(accessToken);
  } catch {}
  let revoked = false;
  if (refreshClaims) {
    const result = await User.updateOne(
      {
        _id: refreshClaims._id,
        authSessionId: refreshClaims.sid,
        refreshToken: hashToken(refreshToken),
      },
      { $unset: { refreshToken: "", authSessionId: "" } },
    );
    revoked = result.modifiedCount === 1;
  }
  if (accessClaims && !revoked) {
    await User.updateOne(
      { _id: accessClaims._id, authSessionId: accessClaims.sid },
      { $unset: { refreshToken: "", authSessionId: "" } },
    );
  }
  return { message: "User logged out successfully" };
};
