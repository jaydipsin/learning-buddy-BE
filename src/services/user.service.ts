import User from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";

export const getUserProfileService = async (userId) => {
  try {
    const user = await User.findById(userId).populate({
      path: "course",
    });
    if (!user) {
      throw new ApiError("User not found", 404);
    }
    return user;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("Error fetching user profile", 500);
  }
};
