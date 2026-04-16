import User from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";

export const getDashboardDataService = async (userId: string) => {
  const userData = User.findById(userId);

  if (!userData) {
    return new ApiError("User not found", 404);
  }

  

};
