import User from "../models/user.model.js";
import dotenv from "dotenv";
import {
  generateAccessToken,
  getUserFromRefreshToken,
} from "../utils/generate-token.js";
import { ApiError } from "../utils/ApiError.js";
import { Request, Response } from "express";
import jwt from "jsonwebtoken";

dotenv.config();

export const handleRefreshToken = async (req: Request, res: Response) => {
  console.log("This is the step 1");
  const refreshToken = req.cookies.refreshToken;
  console.log("This is the step 2", req.cookies.refreshToken);

  if (!refreshToken) {
    throw new ApiError("Refresh token missing", 400);
  }

  const user = getUserFromRefreshToken(refreshToken);

  if (!user) {
    throw new ApiError("Invalid refresh token", 401);
  }

  const dbUser = await User.findOne({ _id: user._id });
  console.log("This is the step 4");

  if (!dbUser) {
    throw new ApiError("User not found", 404);
  }
  console.log("This is the step 5");
  const isTokenExpired = checkRefreshExpired(dbUser.refreshToken);
  if (isTokenExpired) {
    dbUser.refreshToken = null;
    await dbUser.save();
    throw new ApiError("Refresh token has expired, please login again", 401);
  }
  console.log("This is the step 6");
  const accessToken = generateAccessToken(user);
  res.status(200).json({
    message: "Access token refreshed successfully",
    data: {
      accessToken,
    },
  });
};

const checkRefreshExpired = (refreshToken: string) => {
  const currentTime = Math.floor(Date.now() / 1000);
  const decodedToken = getUserFromRefreshToken(refreshToken);
  if (decodedToken.exp < currentTime) {
    return true;
  }
  return false;
};
