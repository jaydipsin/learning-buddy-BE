import { ApiError } from "../utils/ApiError.js";
import User from "../models/user.model.js";
import { ICompleteProfileRequest } from "../validators/complete-profile.validator.js";

export const completeProfileService = async (userData: ICompleteProfileRequest) => {
    try {

        const user = await User.findOneAndUpdate({
            _id: userData.id,
        }, {
            $set: {
                userName: userData.userName,
                avatar: userData.avatar,
                role: userData.role,
                activeCourse: userData.course?.at(0),
                course: userData.course,
            }
        }, { new: true })

        if (!user) {
            throw new ApiError("User not found", 404);
        }

        return user;

    } catch (err: any) {
        throw new ApiError(err.message, 500);
    }
}