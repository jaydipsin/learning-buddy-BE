import { NextFunction, Request, Response } from "express";

export const getDashboardData = async (
  req: Request,
  res: Response,
) => {
  const user = req.user;

};
