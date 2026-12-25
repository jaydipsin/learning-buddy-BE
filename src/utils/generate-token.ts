import jwt from "jsonwebtoken";
import crypto from "crypto";
import { JWT_ACCESS_SECRET_KEY, JWT_REFRESH_SECRET_KEY } from "./global.config.js";
import { IJwtPayload, ITokenData } from "../types/jwt.interface.js";
import { ApiError } from "./ApiError.js";

export const ensureSecrets = () => {
  if (!JWT_ACCESS_SECRET_KEY || !JWT_REFRESH_SECRET_KEY || JWT_ACCESS_SECRET_KEY === JWT_REFRESH_SECRET_KEY) {
    throw new Error("Set distinct JWT access and refresh secrets");
  }
  if (process.env.NODE_ENV === "production" && [JWT_ACCESS_SECRET_KEY, JWT_REFRESH_SECRET_KEY].some(key => Buffer.byteLength(key) < 32)) {
    throw new Error("Production JWT secrets must each contain at least 32 bytes");
  }
};

const signToken = (data: ITokenData, tokenUse: "access" | "refresh") => {
  ensureSecrets();
  if (!data.sid) throw new Error("Session ID is required");
  return jwt.sign(
    { _id: data._id.toString(), email: data.email, role: data.role, sid: data.sid, tokenUse },
    tokenUse === "access" ? JWT_ACCESS_SECRET_KEY : JWT_REFRESH_SECRET_KEY,
    { algorithm: "HS256", expiresIn: tokenUse === "access" ? "15m" : "7d", jwtid: crypto.randomUUID() },
  );
};

const verifyToken = (token: string, tokenUse: "access" | "refresh"): IJwtPayload => {
  ensureSecrets();
  try {
    const payload = jwt.verify(token, tokenUse === "access" ? JWT_ACCESS_SECRET_KEY : JWT_REFRESH_SECRET_KEY,
      { algorithms: ["HS256"] }) as IJwtPayload;
    if (!payload || payload.tokenUse !== tokenUse || !/^[a-f\d]{24}$/i.test(payload._id) ||
        typeof payload.sid !== "string" || !payload.sid || typeof payload.exp !== "number") {
      throw new Error("Invalid claims");
    }
    return payload;
  } catch {
    throw new ApiError(`Invalid or expired ${tokenUse} token`, 401);
  }
};

export const generateRefreshToken = (data: ITokenData) => signToken(data, "refresh");
export const generateAccessToken = (data: ITokenData) => signToken(data, "access");
export const getUserFromRefreshToken = (token: string) => verifyToken(token, "refresh");
export const getUserFromAccessToken = (token: string) => verifyToken(token, "access");
export const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export const generateResetPasswordToken = (_data: ITokenData) => {
  const token = crypto.randomBytes(32).toString("hex");
  return { token, hashedToken: hashToken(token), resetTokenExpiresTime: new Date(Date.now() + 10 * 60 * 1000) };
};
