import jwt from "jsonwebtoken";
import {
  JWT_ACCESS_SECRET_KEY,
  JWT_REFRESH_SECRET_KEY,
} from "./global.config.js";
import crypto from "crypto";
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

const generateResetPasswordToken = (data: ITokenData) => {
  const randomBytes = crypto.randomBytes(32).toString("hex");
  const rawPayload = `${data._id.toString()}-${data.email}-${data.role}-${Date.now()}-${randomBytes}`;
  const token = crypto.createHash("sha256").update(rawPayload).digest("hex");
  const resetTokenExpiresTime = new Date(Date.now() + 10 * 60 * 1000);
  const hashedToken = crypto.createHash("sha256").update(token).digest("hex");
  return {
    token,
    hashedToken,
    resetTokenExpiresTime,
  };
};


export { generateAccessToken, generateRefreshToken, getUserFromRefreshToken, generateResetPasswordToken };

