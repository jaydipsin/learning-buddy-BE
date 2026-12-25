import { ApiError } from "../utils/ApiError.js";
import User from "../models/user.model.js";
import Course from "../models/course.model.js";
import { ICompleteProfileRequest } from "../validators/complete-profile.validator.js";
import { IProfileUpdateRequest } from "../validators/profile.validator.js";

const validateCourses = async (course: string[]) => {
  if (await Course.countDocuments({ _id: { $in: course } }) !== new Set(course).size) {
    throw new ApiError("Select valid courses", 400);
  }
};

export const completeProfileService = async (userData: ICompleteProfileRequest & { id: string }) => {
  await validateCourses(userData.course);
  const user = await User.findOneAndUpdate(
    { _id: userData.id },
    {
      $set: {
        userName: userData.userName,
        avatar: userData.avatar,
        activeCourse: userData.course?.at(0),
        course: userData.course,
      },
    },
    { new: true, runValidators: true },
  );

  if (!user) {
    throw new ApiError("User not found", 404);
  }

  return user;
};

export const updateUserProfileService = async (
  userId: string,
  profileData: IProfileUpdateRequest,
) => {
  const update: Record<string, unknown> = {};

  if (profileData.userName !== undefined) update.userName = profileData.userName;
  if (profileData.avatar !== undefined) update.avatar = profileData.avatar;
  if (profileData.course !== undefined) {
    await validateCourses(profileData.course);
    update.course = profileData.course;
    update.activeCourse = profileData.course[0];
  }

  try {
    const user = await User.findByIdAndUpdate(
      userId,
      { $set: update },
      { new: true, runValidators: true },
    );

    if (!user) {
      throw new ApiError("User not found", 404);
    }

    return user;
  } catch (error: any) {
    if (error instanceof ApiError) throw error;
    if (error?.code === 11000) {
      throw new ApiError("That username is already in use", 409);
    }
    if (error?.name === "ValidationError") {
      throw new ApiError(error.message, 400);
    }
    throw error;
  }
};
