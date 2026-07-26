import { Request, Response } from "express";
import { completeProfileService } from "../services/user-profile.service.js";

export const handleCompleteProfile = async (req:Request,res:Response) => {
  const body = req.body;
  
  const userProfile = await completeProfileService(body);
  return res.status(200).json({success:true,data:userProfile})
}