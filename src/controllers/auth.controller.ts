import dotenv from "dotenv";

import { cookiesConfigration } from "../helper/cookie-config.js";
import { Request, Response } from "express";
import { ApiError } from "../utils/ApiError.js";
import {
  forgotPasswordService,
  loginUserService,
  logoutUserService,
  registerUserService,
  resetPasswordService,
  verifyOtpService,
} from "../services/auth.service.js";

import { getClientIpAddress } from "../utils/helper.js";
import User from "../models/user.model.js";
import { generateResetPasswordToken } from "../utils/generate-token.js";
import { sendPasswordResetEmail } from "../services/email.service.js";
import {
  buildPasswordResetEmailHtml,
  PASSWORD_RESET_EMAIL_SUBJECT,
} from "../constants.js";

dotenv.config();


// ---------------------------------------------------------------
// * Handle user registration, login, logout, and OTP verification
// ---------------------------------------------------------------

export const handleRegister = async (req: Request, res: Response) => {
  const body = req.body;

  const tokens = await registerUserService(body);
  if (!tokens) {
    throw new ApiError("User registration failed", 500);
  }
  const { userData } = tokens;
  console.log("tokens", tokens);
  return res.status(201).json({
    message: "User created successfully",
    data: {
      userData,
    },
  });
};

export const handleLogin = async (req: Request, res: Response) => {
  const user = await loginUserService(req.body, {
    ipAddress: getClientIpAddress(req),
  });
  if (!user) {
    throw new ApiError("User login failed", 500);
  }
  const { accessToken, refreshToken, userData } = user;

  res.cookie("refreshToken", refreshToken, cookiesConfigration);
  res.status(200).json({
    message: "Login successful",
    data: {
      accessToken,
      userData,
    },
  });
};

export const handleLogout = async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new ApiError("Authorization header missing or malformed", 400);
  }
  const accessToken = authHeader.split(" ")[1];

  const refreshToken = req.cookies.refreshToken;
  const logoutResult = await logoutUserService({ accessToken, refreshToken });
  if (!logoutResult) {
    throw new ApiError("Logout failed", 500);
  }
  res.clearCookie("refreshToken", cookiesConfigration);
  return res.status(200).json({ message: "Logout successful" });
};

export const handleOtpVerification = async (req: Request, res: Response) => {
  const { email, otp } = req.body;

  const tokens = await verifyOtpService(email, otp);
  const { accessToken, refreshToken } = tokens;

  res.cookie("refreshToken", refreshToken, cookiesConfigration);
  res.status(200).json({
    message: "Otp verified",
    data: {
      accessToken,
    },
  });
};

export const handleForgotPassword = async (req: Request, res: Response) => {
  const { email } = req.body;

  if (!email) {
    throw new ApiError("Email is required", 400);
  }

  const result = await forgotPasswordService(email);
  return res.status(200).json(result);
};

export const resetPassword = async (req: Request, res: Response) => {
  const { newPassword, confirmNewPassword } = req.body;
  const token = (req.params.token || req.query.token || req.body.token) as string;

  if (!token) {
    throw new ApiError("Reset password token is required", 400);
  }

  const resetPasswordResult = await resetPasswordService(token, newPassword);
  return res.status(200).json(resetPasswordResult);
};

