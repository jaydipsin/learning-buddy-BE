import { cookieOptions, cookiesConfigration } from "../helper/cookie-config.js";
import { Request, Response } from "express";
import { ApiError } from "../utils/ApiError.js";
import {
  forgotPasswordService, loginUserService, logoutUserService,
  registerUserService, resetPasswordService, verifyOtpService, resendOtpService,
} from "../services/auth.service.js";

export const handleRegister = async (req: Request, res: Response) => {
  const { message, userData } = await registerUserService(req.body);
  return res.status(201).json({ message, data: { userData } });
};

export const handleLogin = async (req: Request, res: Response) => {
  const { accessToken, refreshToken, userData, message } = await loginUserService(req.body);
  if (refreshToken) res.cookie("refreshToken", refreshToken, cookiesConfigration);
  else res.clearCookie("refreshToken", cookieOptions);
  return res.status(200).json({ message, data: { accessToken, userData } });
};

export const handleLogout = async (req: Request, res: Response) => {
  const accessToken = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || "")?.[1];
  await logoutUserService({ accessToken, refreshToken: req.cookies.refreshToken });
  res.clearCookie("refreshToken", cookieOptions);
  return res.status(200).json({ message: "Logout successful" });
};

export const handleOtpVerification = async (req: Request, res: Response) => {
  const { accessToken, refreshToken, userData } = await verifyOtpService(req.body.email, req.body.otp);
  res.cookie("refreshToken", refreshToken, cookiesConfigration);
  return res.status(200).json({ message: "OTP verified", data: { accessToken, userData } });
};

export const handleForgotPassword = async (req: Request, res: Response) => {
  return res.status(200).json(await forgotPasswordService(req.body.email));
};

export const handleResendOtp = async (req: Request, res: Response) => {
  return res.status(200).json(await resendOtpService(req.body.email));
};

export const resetPassword = async (req: Request, res: Response) => {
  const token = req.params.token;
  if (typeof token !== "string") throw new ApiError("Reset password token is required", 400);
  const result = await resetPasswordService(token, req.body.newPassword);
  res.clearCookie("refreshToken", cookieOptions);
  return res.status(200).json(result);
};
