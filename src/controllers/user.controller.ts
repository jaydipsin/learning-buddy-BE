import { NextFunction, Request, Response } from "express";
import { getUserProfileService } from "../services/user.service.js";

export const handleUserProfile = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const dbUser = await getUserProfileService(req.user._id);

    const userData = {
      id: dbUser._id,
      _id: dbUser._id,
      userName: dbUser.userName,
      avatar: dbUser.avatar,
      email: dbUser.email,
      role: dbUser.role,
      isUserVerified: dbUser.isUserVerified,
      activeCourse: dbUser.activeCourse,
      course: dbUser.course?.map((course: any) => ({
        id: course._id,
        name: course.name,
        isCurrentlyActive: String(course._id) === String(dbUser.activeCourse),
        subjects: course?.subjects?.map((subject: any) => ({
          id: subject._id,
          name: subject.name,
        })),
      })),
      streak: dbUser.streak,
      isPremium: dbUser.isPremium,
    };

    return res.status(200).json({
      message: "User profile fetched successfully",
      data: {
        userData,
      },
    });
  } catch (error) {
    next(error);
  }
};
