import { generateError } from "../helper/generate-error.js";
import User from "../models/user.model.js";
import dotenv from "dotenv";
import {
  generateAccessToken,
  getUserFromToken,
} from "../utils/generate-token.js";
import { ApiError } from "../utils/ApiError.js";
import { Request, Response } from "express";

dotenv.config();

export const handleRefreshToken = async (req: Request, res: Response) => {
  console.log("This is the step 1");
  const refreshToken = req.cookies.refreshToken;
  console.log("This is the step 2", req.cookies.refreshToken);

  if (!refreshToken) {
    throw new ApiError("Refresh token missing", 400);
  }

  const user = getUserFromToken(refreshToken);

  if (!user) {
    throw new ApiError("Invalid refresh token", 401);
  }

  const dbUser = await User.findOne({ _id: user._id });
  console.log("This is the step 4");

  if (!dbUser) {
    throw new ApiError("User not found", 404);
  }
  console.log("This is the step 5");
  const isTokenExpired = checkRefreshExpired(dbUser);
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

const checkRefreshExpired = (user) => {
  const currentTime = Math.floor(Date.now() / 1000);
  if (user.exp < currentTime) {
    return true;
  }
  return false;
};
