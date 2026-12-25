import { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/ApiError.js";

export const globalErrorHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (res.headersSent) return next(err);
  const duplicate = err?.cause?.errorResponse?.code === 11000 || err?.code === 11000;
  const candidate = err?.statusCode || err?.status;
  const statusCode = duplicate ? 409 : Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : 500;
  const message = duplicate ? "Account or resource already exists" : err instanceof ApiError
    ? err.message : statusCode < 500 ? "Invalid request" : "Internal Server Error";
  if (statusCode >= 500) console.error("Request failed with status", statusCode);
  res.status(statusCode).json({ success: false, message, data: null });
};
