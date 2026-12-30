import { NextFunction, Request, Response } from "express";
import { getUserProfileService } from "../services/user.service.js";
import { studyStreak } from "../services/streak.service.js";
import User from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";

export const handleStudyStreak = async (req: Request, res: Response) => {
  const user = await User.findById(req.user._id).select("streak lastStudyDay recentStudyDays longestStreak").lean();
  if (!user) throw new ApiError("User not found", 404);
  res.set("Cache-Control", "private, no-store").json({ data: studyStreak(user) });
};

export const handleUserProfile = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const dbUser = await getUserProfileService(req.user._id);

    const progress = studyStreak(dbUser);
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
      streak: progress.days,
      studyStreak: progress,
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
