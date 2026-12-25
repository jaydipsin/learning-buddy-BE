import express, { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import rateLimit from "express-rate-limit";
import passport, { googleEnabled } from "../config/passport.js";
import {
  handleLogin, handleRegister, handleLogout, handleForgotPassword, handleOtpVerification, resetPassword, handleResendOtp,
} from "../controllers/auth.controller.js";
import { handleRefreshToken } from "../controllers/refresh.controller.js";
import { validate } from "../middlewares/validate.middleware.js";
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, verifyOtpSchema } from "../validators/auth.validator.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { allowedOrigins, clientUrl, cookiesConfigration, oauthCookieOptions } from "../helper/cookie-config.js";
import { createSession } from "../services/auth.service.js";
import { ApiError } from "../utils/ApiError.js";
import { IUser } from "../models/user.model.js";

const router = express.Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { message: "Too many authentication requests. Please try again later." },
});
const otpLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 15, standardHeaders: true, legacyHeaders: false,
  message: { message: "Too many OTP requests. Please try again later." },
});
const refreshLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 120, standardHeaders: true, legacyHeaders: false,
  message: { message: "Too many refresh requests. Please try again later." },
});

// An allowlisted Origin is required for cross-origin browser credential requests.
// Requests from non-browser clients without Origin remain supported.
const checkOrigin = (req: Request, res: Response, next: NextFunction) => {
  const origin = req.get("Origin");
  const fetchSite = req.get("Sec-Fetch-Site");
  if ((origin && !allowedOrigins.has(origin)) || (!origin && (fetchSite === "cross-site" || fetchSite === "same-site"))) {
    return next(new ApiError("Origin not allowed", 403));
  }
  next();
};
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
router.post("/login", checkOrigin, authLimiter, validate(loginSchema), asyncHandler(handleLogin));
router.post("/register", checkOrigin, authLimiter, validate(registerSchema), asyncHandler(handleRegister));
router.post("/logout", checkOrigin, asyncHandler(handleLogout));
router.post("/forgot-password", checkOrigin, authLimiter, validate(forgotPasswordSchema), asyncHandler(handleForgotPassword));
router.post("/reset-password/:token", checkOrigin, authLimiter, validate(resetPasswordSchema), asyncHandler(resetPassword));
router.get("", (_req, res) => res.json({ message: "Auth route" }));
router.get("/refresh", checkOrigin, refreshLimiter, asyncHandler(handleRefreshToken));
router.post("/refresh", checkOrigin, refreshLimiter, asyncHandler(handleRefreshToken));
router.post("/verify-otp", checkOrigin, otpLimiter, validate(verifyOtpSchema), asyncHandler(handleOtpVerification));
router.post("/resend-otp", checkOrigin, otpLimiter, validate(forgotPasswordSchema), asyncHandler(handleResendOtp));

const oauthFailure = (res: Response) => res.redirect(`${clientUrl}/auth?error=google_auth_failed`);
router.get("/google", authLimiter, (req, res, next) => {
  if (!googleEnabled) return next(new ApiError("Google sign-in is unavailable", 503));
  const state = crypto.randomBytes(32).toString("hex");
  res.cookie("oauthState", state, { ...oauthCookieOptions, maxAge: 10 * 60_000 });
  return passport.authenticate("google", { scope: ["profile", "email"], session: false, state })(req, res, next);
});

router.get("/callback/google", (req, res, next) => {
  const state = req.query.state;
  const expected = req.cookies.oauthState;
  res.clearCookie("oauthState", oauthCookieOptions);
  if (!googleEnabled || typeof state !== "string" || typeof expected !== "string" ||
      !/^[a-f\d]{64}$/.test(state) || !/^[a-f\d]{64}$/.test(expected) ||
      !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(expected)) || typeof req.query.code !== "string") {
    return oauthFailure(res);
  }
  passport.authenticate("google", { session: false }, async (err: unknown, user: IUser) => {
    if (err || !user) return oauthFailure(res);
    try {
      const { refreshToken } = await createSession(user, { googleId: user.googleId });
      res.cookie("refreshToken", refreshToken, cookiesConfigration);
      return res.redirect(`${clientUrl}/auth?oauth=success`);
    } catch {
      return oauthFailure(res);
    }
  })(req, res, next);
});

export default router;
