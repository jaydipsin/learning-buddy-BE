import express from "express";

import {
  handleLogin,
  handleRegister,
  handleLogout,
  handleForgotPassword,
  handleOtpVerification,
  resetPassword,
} from "../controllers/auth.controller.js";
import { handleRefreshToken } from "../controllers/refresh.controller.js";
import { validate } from "../middlewares/validate.middleware.js";
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "../validators/auth.validator.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { transactionMiddleware } from "../middlewares/transaction.middleware.js";
import passport from "passport";
const router = express.Router();

router.post(
  "/login",
  transactionMiddleware,
  validate(loginSchema),
  asyncHandler(handleLogin),
);
router.post(
  "/register",
  transactionMiddleware,
  validate(registerSchema),
  asyncHandler(handleRegister),
);
router.post("/logout", asyncHandler(handleLogout));
router.post(
  "/forgot-password",
  transactionMiddleware,
  validate(forgotPasswordSchema),
  asyncHandler(handleForgotPassword),
);
router.post(
  "/reset-password/:token",
  transactionMiddleware,
  validate(resetPasswordSchema),
  asyncHandler(resetPassword),
);

router.get("", (req, res) => {
  res.json({ message: "Auth route" });
});
// Renew Token

router.get(
  "/refresh",
  transactionMiddleware,
  asyncHandler(handleRefreshToken),
);

// Verify OTP
router.post(
  "/verify-otp",
  transactionMiddleware,
  asyncHandler(handleOtpVerification),
);

// Google social login route

router.get("/google", passport.authenticate("google", { scope: ["profile", "email"], session: false }));

router.get("/callback/google", (req, res, next) => {
  passport.authenticate("google", { session: false }, async (err: any, user: any) => {
    if (err || !user) {
      console.error("Google authentication error:", err);
      return res.redirect("http://localhost:8100/login?error=google_auth_failed");
    }
    try {
      const { generateAccessToken, generateRefreshToken } = await import("../utils/generate-token.js");
      const { cookiesConfigration } = await import("../helper/cookie-config.js");

      const accessToken = generateAccessToken(user);
      const refreshToken = generateRefreshToken(user);

      // Save refresh token to user database
      user.refreshToken = refreshToken;
      await user.save();

      // Set cookie
      res.cookie("refreshToken", refreshToken, cookiesConfigration);

      // Redirect to frontend dashboard (or login page first to save credentials)
      return res.redirect(`http://localhost:8100/auth/complete-profile?token=${accessToken}`);
    } catch (error) {
      console.error("Error generating tokens for Google user:", error);
      return res.redirect("http://localhost:8100/login?error=token_generation_failed");
    }
  })(req, res, next);
});



export default router;
