import jwt from "jsonwebtoken";
import {
  JWT_ACCESS_SECRET_KEY,
  JWT_REFRESH_SECRET_KEY,
} from "./global.config.js";
import { IUser } from "../models/user.model.js";
import mongoose from "mongoose";
import { IJwtPayload, ITokenData } from "../types/jwt.interface.js";

const ensureSecrets = () => {
  if (!JWT_ACCESS_SECRET_KEY || !JWT_REFRESH_SECRET_KEY) {
    throw new Error(
      "JWT secret keys are missing. Set JWT_ACCESS_SECRET_KEY and JWT_REFRESH_SECRET_KEY in .env",
    );
  }
};

const generateRefreshToken = (data: ITokenData) => {
  ensureSecrets();
  const refreshToken = jwt.sign(
    {
      _id: data._id.toString(),
      email: data.email,
      role: data.role,
    },
    JWT_REFRESH_SECRET_KEY,
    {
      expiresIn: "7d",
    },
  );
  return refreshToken;
};

const generateAccessToken = (data: ITokenData) => {
  ensureSecrets();
  const accessToken = jwt.sign(
    {
      _id: data._id.toString(),
      email: data.email,
      role: data.role,
    },
    JWT_ACCESS_SECRET_KEY,
    {
      expiresIn: "15m",
    },
  );
  return accessToken;
};

const getUserFromRefreshToken = (token: string): IJwtPayload => {
  ensureSecrets();
  const user = jwt.verify(token, JWT_REFRESH_SECRET_KEY) as IJwtPayload;
  return user;
};

export { generateAccessToken, generateRefreshToken, getUserFromRefreshToken };

