import { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/ApiError.js";
import { getUserFromAccessToken } from "../utils/generate-token.js";
import User from "../models/user.model.js";

export const authMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || "")?.[1];
    if (!token) throw new ApiError("Access token is missing or malformed", 401);
    const claims = getUserFromAccessToken(token);
    const user = await User.findOne({ _id: claims._id, authSessionId: claims.sid, isUserVerified: true });
    if (!user) throw new ApiError("Session is no longer active", 401);
    req.user = { _id: user._id, email: user.email, role: user.role };
    next();
  } catch (error) {
    next(error);
  }
};
