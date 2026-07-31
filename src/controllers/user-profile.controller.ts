import { Request, Response } from "express";
import { completeProfileService } from "../services/user-profile.service.js";

export const handleCompleteProfile = async (req: Request, res: Response) => {
  const body = req.body;
  const userId = req.user?._id || body.id;
  
  const userProfile = await completeProfileService({ ...body, id: userId });
  return res.status(200).json({ success: true, data: userProfile });
};