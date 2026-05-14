import { NextFunction, Request, Response } from "express";

export const globalErrorHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  // 1. Fallback logic: Use the property if it exists, otherwise default to 500
  let statusCode = err.statusCode || err.status || 500;

  // 2. Handle specific DB errors (like MongoDB Duplicate Key)
  if (err?.cause?.errorResponse?.code === 11000 || err?.code === 11000) {
    statusCode = 409;
  }

  // 3. Ensure we have a readable message
  const message = err.message || "Internal Server Error";
  const data = err.data || null;

  // Debugging.statusCode logs
  console.error("--- Error Caught ---");
  console.error("Message:", message);
  console.error("Status Code:", statusCode);
  if (err.stack) console.error("Stack:", err.stack);

  // 4. CRITICAL: Use the 'statusCode' variable, NOT 'err.statusCode'
  // Because err.statusCode might be undefined, but our variable has a fallback.
  res.status(statusCode).json({
    success: false,
    message: message,
    data: data,
    // Optional: Only show stack trace in development
    stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
  });
};