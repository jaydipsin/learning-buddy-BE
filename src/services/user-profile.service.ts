import { ApiError } from "../utils/ApiError.js";
import User from "../models/user.model.js";
import { ICompleteProfileRequest } from "../validators/complete-profile.validator.js";
import { IProfileUpdateRequest } from "../validators/profile.validator.js";

export const completeProfileService = async (userData: ICompleteProfileRequest) => {
  const user = await User.findOneAndUpdate(
    { _id: userData.id },
    {
      $set: {
        userName: userData.userName,
        avatar: userData.avatar,
        role: userData.role,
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
