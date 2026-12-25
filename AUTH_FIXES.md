# Backend authentication audit and fixes

Baseline: `d1017e3`. Scope: signup, email verification, login, token refresh, logout, password recovery, Google OAuth, authenticated routes, and deployment configuration.

## Start here: how authentication works on the server

The backend decides who a user is, whether their account is verified, and what that user is allowed to do. It stores account and session information in MongoDB.

- **Access JWT:** A signed token valid for 15 minutes. The frontend includes it when calling a protected API. The server checks the signature, expiry and active session.
- **Refresh JWT:** A credential held in an HttpOnly browser cookie with a seven-day sliding lifetime. It is used to obtain a new access JWT. MongoDB stores a hash (fingerprint) of the current refresh credential.
- **Session ID:** A random identifier for the current login. Both tokens carry it. The backend checks it against MongoDB, which lets it reject tokens from a signed-out or replaced session.

For example, when a student signs in, the backend checks the password and email verification status, creates a session, and issues the two tokens. When the access token expires, the frontend calls `/auth/refresh`. The server checks the current refresh credential, creates a replacement refresh token and issues a new access token. Signing out removes the session from MongoDB, so its old access and refresh tokens can no longer authorize requests.

## What was broken and how we fixed it

### 1. Registration and account permissions

**Before:** Public registration accepted an `admin` role supplied by the caller. Profile completion could also write a role or receive a user ID chosen by the caller. This meant changing the request body could potentially turn a normal student into an administrator.

**Fix:** Public registration permits only students. The backend always saves the student role itself. Profile completion uses the authenticated user's ID and updates only profile fields, such as name, avatar and courses. The stored role controls authorization.

**Example:** Sending `role: "admin"` in a signup request is rejected, even if someone bypasses the frontend and calls the API directly.

Files: `src/validators/auth.validator.ts`, `src/validators/complete-profile.validator.ts`, `src/services/auth.service.ts`, `src/services/user-profile.service.ts`.

### 2. Invalid account data and credential logging

**Before:** Email and username formatting was inconsistent. Invalid course IDs and oversized passwords could reach the database or bcrypt. In addition, debug logs printed submitted credentials, user records, OTP email contents and Google configuration. Server errors could expose database details or stack traces.

**Fix:** Zod validates and normalizes account input, checks that passwords match, respects bcrypt's maximum of 72 UTF-8 bytes and requires valid, existing courses. Failed password logins use a generic error, including unknown or Google-only accounts. We removed sensitive debug logging and return controlled error messages, including generic messages for unexpected failures and duplicate account conflicts.

**Example:** `Student@example.com` and `student@example.com` are treated as the same email identity. An invalid course ID is rejected before a user is created, and the password never appears in the validation log.

### 3. Creating and verifying an account reliably

**Before:** Registration used a transaction middleware, but its database operations were performed outside the transaction session. The response was also overridden asynchronously, making failure and retry behavior difficult to reason about. An unverified student's login could return a successful login message and attempt to set a missing refresh token.

**Fix:** We removed that middleware from auth routes and use conditional MongoDB operations for individual state changes. Signing up with the same credentials again, or signing in, can continue verification if mail delivery previously failed. An unverified login returns an explicit null access token and verification instructions; it clears any stale browser refresh cookie. Successful OTP verification marks the account verified and creates its session.

**Example:** A student registers while the email provider is temporarily down. Their unverified account still exists, so they can retry verification by signing in again.

### 4. OTP security and resend behavior

**Before:** Sending the OTP email was not awaited, so the API could report success before confirming mail submission. The OTP was exposed in logs. There were no effective guess limits, and two simultaneous verification requests could potentially reuse a code.

**Fix:** The server generates a random six-digit code, stores its bcrypt hash, and waits for the mail provider's response. An issued code expires after five minutes and allows five guesses. A MongoDB conditional update reserves each guess, and a successful verification consumes the code once. A 60-second resend cooldown and per-IP rate limits reduce repeated requests. If sending fails, the undelivered code is removed so the student can try again.

**Example:** If a student uses a verification code successfully, submitting the same code a second time is rejected. Repeated incorrect guesses eventually require a new code.

Files: `src/models/otp.model.ts`, `src/services/auth.service.ts`, `src/services/email.service.ts`, `src/routes/auth.route.ts`.

### 5. Validating access tokens on every protected request

**Before:** When an access token expired, the authentication middleware attempted to renew it from the cookie while processing the original protected request. It did not check that the refresh token matched the current one stored for the account. A previously revoked credential could therefore still be accepted.

**Fix:** An access token and refresh token now have separate purpose claims and signing secrets, an expiry, a session ID and a unique token ID. The authentication middleware verifies the bearer access JWT using HS256, checks that the account is verified and the session still exists in MongoDB, and reads the current role from the database. Expired or invalid tokens produce HTTP 401. Renewal occurs through the dedicated `/auth/refresh` endpoint.

**Example:** If a student logs out, a previously issued access token cannot be used to load their profile, even when that token's 15-minute expiry has not yet arrived.

Files: `src/utils/generate-token.ts`, `src/middlewares/auth.middleware.ts`.

### 6. Refresh-token rotation and replay protection

**Before:** The original refresh token was stored directly in MongoDB. It did not change when used, and stale refresh requests could interfere with a legitimate new session.

**Fix:** MongoDB stores the SHA-256 hash of the refresh token and the current session ID. When `/auth/refresh` is called, the backend verifies the JWT and compares its hash and session to the stored values. It replaces that hash in a conditional update and sends a new refresh cookie and access token. If the old token is presented again, the server rejects it without clearing the valid replacement. Starting another login creates a new session and replaces the previous one.

**Example:** Two requests try to use the same refresh credential simultaneously. Only one can replace the current stored hash. The other receives HTTP 401, and the newly issued refresh credential remains valid. The frontend coordinates refresh to avoid this race in normal use.

### 7. Logout and session revocation

**Before:** Logout required valid access and refresh tokens. Revocation also used an in-memory blacklist, which could be lost after the backend restarted or when requests reached another server instance.

**Fix:** Logout uses a valid current refresh cookie or the bearer session to remove the sign-in session from MongoDB. The browser cookie is cleared even when the access token has expired. A second logout is safe. Because every protected request checks the stored session, revocation survives server restarts.

**Example:** A student leaves the app open until their access token expires and then clicks logout. The refresh cookie can still identify and revoke the session.

### 8. Password recovery

**Before:** Password recovery responses could reveal whether an email was registered. Reset tokens could be reused concurrently, and changing the password could leave existing sessions active.

**Fix:** The forgot-password API returns a generic message whether an eligible account exists or not. Eligible users receive a random, single-use reset link valid for ten minutes, with only its hash stored. If mail delivery fails, the stored token is removed for retry. A conditional password update consumes the token and removes the existing session together. The student signs in again using the new password.

**Example:** Opening an old reset link after successfully changing the password returns an invalid or expired token error. The previous password and revoked session are no longer usable.

### 9. Google OAuth sign-in

**Before:** Google login exposed the application's access JWT in the frontend callback URL, printed sensitive Google configuration, had no state check, and could create users with colliding usernames or fake passwords. Linking accounts based only on a matching email could be unsafe.

**Fix:** When the user starts Google sign-in, the server generates a random state value and saves it in a short-lived HttpOnly cookie. The callback must return the matching state, which is then cleared. The Google identity must provide a verified email and provider identity ID. A returning Google user is looked up by that provider ID; new users receive a unique username and have no fake password. Existing local accounts are not automatically linked to Google. On success the server sets the application refresh cookie and redirects to `/auth?oauth=success`. Angular obtains its access token using `/auth/refresh`. If Google is unconfigured, the route returns a controlled 503.

**Local follow-up:** The frontend originally called port 4000. Changing the local callback to port 5000 could make Google reject sign-in because its authorized callback must match exactly. The manually run backend and frontend now use `http://localhost:4000`, with the callback `http://localhost:4000/auth/callback/google`. The generated authorization redirect has been tested locally; real Google consent and account exchange still require testing.

Files: `src/config/passport.ts`, `src/routes/auth.route.ts`, `src/helper/cookie-config.ts`.

### 10. Cookies, CORS and deployment security

**Before:** Cookies lacked the Secure flag for production, and allowed browser origins were hardcoded to development URLs. This could break session restoration on a deployed frontend and made the cookie policy difficult to configure correctly.

**Fix:** The refresh cookie is HttpOnly, host-only and Secure in production, with SameSite Lax by default. Cross-site cookies require an explicit production HTTPS configuration. CORS allows configured trusted frontend origins. Authentication routes check the request origin and browser fetch metadata, including refresh and logout. Their responses are non-cacheable and use a no-referrer policy. The backend won't start with missing or identical JWT secrets, or insufficiently long production secrets.

**Result:** Local `http://localhost:8100` can call the local API with credentials. Production can use its configured HTTPS frontend origin and secure cookies.

### 11. Profile and protected routes

**Before:** Dashboard and test routes repeated the authentication middleware already applied at `/api`, causing duplicate database checks. The profile response was missing verification status, avatar and reliable active-course information.

**Fix:** One auth guard protects the API routes, while the pre-login course catalog stays public for signup. The canonical profile includes verification status, role, name, avatar and courses. The active course is determined from the user's stored active-course ID. Sensitive authentication fields are excluded from profile serialization. Angular can use this single response when deciding where to navigate.

### 12. Starting the backend and preparing Docker

**Before:** The production start script pointed to `dist/app.ts`, which does not exist after TypeScript compilation. The development start script referenced Nest even though this backend uses Express. Docker's build context could include local secrets and generated files.

**Fix:** `npm run build` compiles the backend, `npm start` runs `dist/app.js`, and `npm run start:dev` uses `tsx watch src/app.ts`. Startup now waits for the required user and OTP database indexes. The Dockerfile-specific ignore excludes local environment files, private key material, repository metadata, dependencies and temporary/build output. The local and Docker configuration use the same public OAuth port 4000.

## API contract

All `/auth` responses use `Cache-Control: no-store`. Access tokens are sent as `Authorization: Bearer <accessToken>` on protected requests. Refresh credentials exist only in the HttpOnly `refreshToken` cookie; clients must enable credentials for trusted cross-origin auth requests.

| Method and path | Successful response / behavior |
| --- | --- |
| `POST /auth/register` | `201 { message, data: { userData } }`; sends OTP, no session. Repeating matching credentials for an unverified account resumes verification. |
| `POST /auth/login` | `200 { message, data: { accessToken, userData } }`; verified users get a new refresh cookie, unverified users receive `accessToken: null` and verification instructions. Invalid credentials return 401. |
| `POST /auth/resend-otp` | Body `{ email }`; generic 200 message. Unverified users receive a fresh OTP when cooldown allows. |
| `POST /auth/verify-otp` | Body `{ email, otp }`, with OTP a six-character digit string; `200 { message, data: { accessToken, userData } }`, including verified user data and refresh cookie. Invalid/exhausted/expired/consumed codes return 400. |
| `GET /auth/refresh` | Existing frontend method retained (POST also supported); `200 { message, data: { accessToken } }` and rotated refresh cookie. Missing, expired, or stale tokens return 401. Frontend should single-flight refresh. |
| `POST /auth/logout` | `200 { message }`; revokes the current session and clears cookie even if bearer is expired or missing. |
| `POST /auth/forgot-password` | Body `{ email }`; generic 200 message. Eligible users receive reset link at `/reset-password?token=...`. |
| `POST /auth/reset-password/:token` | Body `{ newPassword, confirmNewPassword }`; `200 { message }` and clears cookie. Invalid/expired/reused token returns 400. |
| `GET /auth/google` | 302 redirect to Google including state; 503 if Google is disabled. |
| `GET /auth/callback/google` | On success, HttpOnly refresh cookie and redirect to `/auth?oauth=success`; on failure, redirect to `/auth?error=google_auth_failed`. No application JWT goes in the URL. Frontend refreshes and fetches profile on success. |
| `GET /api/user/profile` | `200 { message, data: { userData } }`; contains `id`, `_id`, `userName`, `avatar`, `email`, `role`, `isUserVerified`, `course`, `activeCourse`, `streak`, `isPremium`. |
| `PUT /api/complete-profile` / `PATCH /api/profile` | Updates authenticated user's profile and course assignments. Submitted IDs/roles cannot alter authorization role or target another account. |

An invalid/expired access JWT always produces 401 on protected routes. Public `/api/learning-buddy/courses` is intentionally available for enrollment before login.

## Verification

- `npm run build`: TypeScript compilation passed.
- `npm test`: 8/8 focused synthetic, isolated regression tests passed, covering validation, role escalation, token-type separation, expired tokens, rotation/replay race, current role/session authorization, logout, reset token consumption, OTP guess cap, and Google unverified-email/account-collision rejection. Tests use mocked database calls and never send mail.
- Parent integration smoke: 27 HTTP checks passed against the isolated MongoDB replica set and local synthetic SMTP on backend port 5501. Covered student registration, unverified login, received OTP, invalid/used OTP, login/profile, wrong-password denial, admin denial, origin checks, refresh rotation/replay rejection, logout invalidation, forgot/reset email link, reset reuse denial, new password, Google redirect and invalid state rejection. No real accounts or emails were used. Parent also verified Compose syntax with `docker compose config --quiet`; Docker engine was offline.
- Local OAuth port correction: verified the actual `/auth/google` route returns a 302 authorization redirect with `redirect_uri=http://localhost:4000/auth/callback/google` and a state parameter. Google consent and identity exchange still require a real browser sign-in.
- Local synthetic email setup: only `NODE_ENV=test` with `AUTH_TEST_SMTP_PORT=<local SMTP receiver port>` enables a localhost-only insecure test transport. Without a valid port, test mail is disabled. Production/development use configured mail credentials normally.

## Configuration and remaining deployment checks

- Local defaults are frontend `http://localhost:8100`, public backend `http://localhost:4000`, and `GOOGLE_CALLBACK_URL=http://localhost:4000/auth/callback/google`. The earlier change to port 5000 caused Google's registered redirect URI to mismatch. Restored port 4000 for manual development; Docker exposes port 4000 while retaining its internal port 5000. Keep frontend base URL, backend port, OAuth registration and Compose port mapping aligned. Set `MONGO_URI` for a replica set where transactions are supported by the other backend features.
- Production: set `NODE_ENV=production`, `CLIENT_URL` to the real HTTPS frontend origin, and optional comma-separated `CORS_ORIGINS` to additional exact trusted origins. Prefer same-site HTTPS frontend/backend deployments; set `AUTH_COOKIE_SAME_SITE=none` only when cross-site deployment is required. Browser third-party cookie restrictions may prevent cross-site refresh even with `SameSite=None`.
- Use separately generated random JWT access and refresh secrets of at least 32 bytes each, passed via deployment secret variables and never committed. Startup rejects missing or identical secrets, and production rejects insufficient length. Old JWTs lack session IDs/token types and require a fresh login during rollout; legacy plaintext refresh fields should be cleared through an authorized one-time database migration during deployment. The system retains one active session per user (new login signs out older devices), with a sliding seven-day refresh lifetime and 15-minute access lifetime. Old or stale refresh tokens cannot authenticate.
- Set `TRUST_PROXY_HOPS` to the exact number of trusted reverse proxies between clients and Express, for example `1` for one controlled proxy. Ensure the origin server is reachable only through that proxy when enabled. Production requires HTTPS so cookies are Secure. Store Google client ID/secret and mail credentials securely; register the exact HTTPS backend OAuth callback in Google Cloud. Verify real Google account login, cancel/denial, existing-account collision behavior, and the callback-to-frontend refresh flow after deployment. Account linking is currently deliberately unsupported; existing local users sign in with email/password.
- Auth endpoint rate limiting is per process/IP, with OTP attempt counts and resend cooldown enforced in MongoDB. Configure a shared rate-limit store or gateway protection if deploying multiple instances. Forgot-password bodies are generic, but SMTP delivery timing can vary; a durable asynchronous mail queue and account-level login throttling remain recommended hardening. Google mailbox ownership and explicit account linking require further product decisions for third-party email addresses.
- Review existing administrative accounts before launch; the previous public role-assignment vulnerability might have created elevated accounts. Only trusted administrative provisioning should assign admin privileges. No existing roles were changed by this patch.
- Docker engine and actual Google/production SMTP service were unavailable for testing. Perform a production-like HTTPS browser smoke test including credentialed CORS, cookie restrictions, real provider redirect, email delivery, refresh and logout.

References: [OWASP OAuth 2.0 guidance](https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html), [OWASP password recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), [Google identity claims](https://developers.google.com/identity/openid-connect/openid-connect).
