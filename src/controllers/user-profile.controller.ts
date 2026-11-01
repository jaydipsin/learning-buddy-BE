import { Request, Response } from "express";
import {
  completeProfileService,
  updateUserProfileService,
} from "../services/user-profile.service.js";
import { getUserProfileService } from "../services/user.service.js";

export const handleCompleteProfile = async (req: Request, res: Response) => {
  const body = req.body;
  const userId = req.user?._id;
  
  const userProfile = await completeProfileService({ ...body, id: userId });
  return res.status(200).json({ success: true, data: userProfile });
};

export const handleGetProfile = async (req: Request, res: Response) => {
  const user = await getUserProfileService(req.user?._id);
  return res.status(200).json({
    message: "Profile fetched successfully",
    data: user,
  });
};

export const handleUpdateProfile = async (req: Request, res: Response) => {
  const user = await updateUserProfileService(req.user?._id, req.body);
  return res.status(200).json({
    message: "Profile updated successfully",
    data: user,
  });
};