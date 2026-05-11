import { NextFunction, Request, Response } from "express";

export const globalErrorHandler = (err: any, req: Request, res: Response, next: NextFunction) => {
  let statusCode = err.statusCode || 500;
  if (err?.cause?.errorResponse?.code === 11000) statusCode = 409;

  const message = err.message || "Internal Server Error";
  const data = err.data || null;
  console.log("error : ", err);
  console.log("message : ", message);
  console.log("data : ", data);
  console.log("status code : ", err.statusCode);
  res.status(err.statusCode).json({
    success: false,
    message: message,
    data: data,
  });
};
