import { Request } from "express";

export const getClientIpAddress = (req: Request): string => {
  const forwardedFor = req.headers["x-forwarded-for"];
  const clientIpAddress =
    (typeof forwardedFor === "string" && forwardedFor.split(",")[0]?.trim()) ||
    (Array.isArray(forwardedFor) && forwardedFor[0]) ||
    req.ip ||
    req.socket.remoteAddress ||
    "Unknown IP";

  return clientIpAddress;
};
