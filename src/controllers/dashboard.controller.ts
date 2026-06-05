import { NextFunction, Request, Response } from "express";
import { getDashboardDataService } from "../services/dashboard.service.js";

export const getDashboardData = async (req: Request, res: Response) => {
  const user = req.user;

  const dashboardDetails = await getDashboardDataService(user._id);

  res.json(dashboardDetails);
};
