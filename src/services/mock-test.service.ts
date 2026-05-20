import { getUserDataById } from "../helper/data-retrive.js";
import mockTestModel from "../models/mock-test.model.js";
import questionsModel from "../models/questions.model.js";
import { GeneratedQuestion } from "../types/global.types.js";
import { ApiError } from "../utils/ApiError.js";

export const generateMockTestService = async (
  questions: GeneratedQuestion[],
  userId: string,
) => {
  try {
    const userData = await getUserDataById(userId);
    if (!userData) {
      throw new Error("User not found");
    }

    const questionDocs = await Promise.all(
      questions.map((q) =>
        questionsModel.create({
          text: q.text,
          options: q.options,
          source: "LLM",
        }),
      ),
    );

    const mockTestPayload = {
      type: "CUSTOM",
      createdBy: userId,
      questions: questionDocs.map((q) => ({
        questionId: q._id,
        marks: 1,
        negativeMarks: 0,
      })),
    };

    const mockTest = await mockTestModel.create(mockTestPayload);
    return mockTest;
  } catch (error) {
    throw new ApiError(
      error.message || "Failed to generate mock test",
      error.statusCode || 500,
    );
  }
};
