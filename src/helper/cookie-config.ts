import dotenv from "dotenv";
import { CookieOptions } from "express";
dotenv.config();

const secure = process.env.NODE_ENV === "production";
const configuredClient = new URL(process.env.CLIENT_URL || "http://localhost:8100");
if (secure && (!process.env.CLIENT_URL || configuredClient.protocol !== "https:")) {
  throw new Error("Production CLIENT_URL must use HTTPS");
}
export const clientUrl = configuredClient.origin;
export const allowedOrigins = new Set([
  clientUrl,
  ...((process.env.CORS_ORIGINS || "").split(",").map(origin => origin.trim()).filter(Boolean)),
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:8100", "http://localhost:8101"]),
]);
const sameSite = process.env.AUTH_COOKIE_SAME_SITE === "none" ? "none" : "lax";
if (sameSite === "none" && !secure) throw new Error("Cross-site auth cookies require production HTTPS");
export const cookieOptions: CookieOptions = { httpOnly: true, secure, sameSite, path: "/" };
export const cookiesConfigration: CookieOptions = { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 };
export const oauthCookieOptions: CookieOptions = { httpOnly: true, secure, sameSite: "lax", path: "/auth/callback/google" };
