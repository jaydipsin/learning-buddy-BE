import { NextFunction, Request, Response } from "express";
import { getUserProfileService } from "../services/user.service.js";

export const handleUserProfile = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const dbUser = await getUserProfileService(req.user._id);

  // const userData = {
  //   id: dbUser._id,
  //   userName: dbUser.userName,
  //   email: dbUser.email,
  //   organizationName: dbUser.organizationName,
  //   parentEmail: dbUser.parentEmail,
  //   role: dbUser.role,
  //   course: dbUser.course?.map((course) => ({
  //     id: course._id,
  //     name: course.name,
  //     isCurrentlyActive: course.isCurrentlyActive,
  //     subjects: course.subjects.map((subject) => ({
  //       id: subject._id,
  //       name: subject.name,
  //     })),
  //   })),
  //   streak: dbUser.streak,
  //   isPremium: dbUser.isPremium,
  // }


  // res.status(200).json(userData);
};
