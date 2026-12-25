import { Request, Response } from "express";
import { refreshSession } from "../services/auth.service.js";
import { cookiesConfigration } from "../helper/cookie-config.js";

export const handleRefreshToken = async (req: Request, res: Response) => {
  const { accessToken, refreshToken } = await refreshSession(req.cookies.refreshToken);
  res.cookie("refreshToken", refreshToken, cookiesConfigration);
  res.status(200).json({ message: "Access token refreshed successfully", data: { accessToken } });
};
