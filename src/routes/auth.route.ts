import express from "express";

import {
  handleLogin,
  handleRegister,
  handleLogout,
  handleForgotPassword,
  handleOtpVerification,
} from "../controllers/auth.controller.js";
import { handleRefreshToken } from "../controllers/refresh.controller.js";
import { validate } from "../middlewares/validate.middleware.js";
import { loginSchema, registerSchema } from "../validators/auth.validator.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { transactionMiddleware } from "../middlewares/transaction.middleware.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";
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
  asyncHandler(handleForgotPassword),
);
router.get("", (req, res) => {
  res.json({ message: "Auth route" });
});
// Renew Token

router.get(
  "/refresh",
  authMiddleware,
  transactionMiddleware,
  asyncHandler(handleRefreshToken),
);

// Verify OTP
router.post(
  "/verify-otp",
  transactionMiddleware,
  asyncHandler(handleOtpVerification),
);

export default router;
