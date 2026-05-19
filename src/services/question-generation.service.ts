import { getUserDataById } from "../helper/data-retrive.js";
import { QuestionGenerationPayload } from "../types/global.types.js";
import { ApiError } from "../utils/ApiError.js";

export const generateQuestionsFromAIService = async (
  body: QuestionGenerationPayload,
  userId: string,
) => {
  const userData = await getUserDataById(userId);
  if (!userData) {
    throw new ApiError("User not found", 404);
  }
  const { activeCourse, progress, } = userData;
};
