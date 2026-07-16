import jwt from "jsonwebtoken";
import { JWT_ACCESS_SECRET_KEY, JWT_REFRESH_SECRET_KEY } from "../utils/global.config.js";
import { isTokenBlackListed } from "../utils/token-blacklist.js";
import { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/ApiError.js";
import { IReqUSer } from "../types/express.js";
import { generateAccessToken } from "../utils/generate-token.js";

export const authMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      throw new ApiError("Access token is missing", 401);
    }

    const accessToken = authHeader.split(" ")[1];
    if (!accessToken) {
      throw new ApiError("Access token is missing", 401);
    }

    // Check if access token is blacklisted
    if (isTokenBlackListed(accessToken)) {
      throw new ApiError("Access token is invalid", 401);
    }

    try {
      // Try to verify the access token
      const decode = jwt.verify(accessToken, JWT_ACCESS_SECRET_KEY) as IReqUSer;
      req.user = decode;
      return next(); // Token is valid, proceed
    } catch (error) {
      // If access token is expired, try to refresh using refresh token
      if (error.name === 'TokenExpiredError') {
        const refreshToken = req.cookies?.refreshToken;
        
        if (!refreshToken) {
          throw new ApiError("Refresh token is missing", 401);
        }

        if (isTokenBlackListed(refreshToken)) {
          throw new ApiError("Refresh token is invalid", 401);
        }

        try {
          // Verify refresh token and get user data
          const refreshDecode = jwt.verify(refreshToken, JWT_REFRESH_SECRET_KEY) as IReqUSer;
          
          // Generate new access token
          const newAccessToken = generateAccessToken({
            _id : refreshDecode._id,
            email : refreshDecode.email,
            role : refreshDecode.role,
          })

          // Attach new access token to response or set it in header
          res.setHeader('x-access-token', newAccessToken);
          
          // Optionally attach to response object for client
          res.locals.newAccessToken = newAccessToken;
          
          req.user = refreshDecode;
          return next();
        } catch (refreshError) {
          throw new ApiError("Invalid refresh token", 401);
        }
      }
      
      throw new ApiError("Invalid access token", 401);
    }
  } catch (error) {
    next(error);
  }
};