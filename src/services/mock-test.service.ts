import { getUserDataById } from "../helper/data-retrive.js";
import mockTestModel from "../models/mock-test.model.js";
import questionsModel from "../models/questions.model.js";
import { GeneratedQuestion } from "../types/global.types.js";
import { ApiError } from "../utils/ApiError.js";

export const createEmptyMockTestService = async (userId: string) => {
  try {
    const userData = await getUserDataById(userId);
    if (!userData) {
      throw new Error("User not found");
    }

    const mockTestPayload = {
      type: "CUSTOM",
      createdBy: userId,
      questions: [],
    };

    const mockTest = await mockTestModel.create(mockTestPayload);
    return mockTest;
  } catch (error: any) {
    throw new ApiError(
      error.message || "Failed to create empty mock test",
      error.statusCode || 500,
    );
  }
};

export const appendQuestionsToMockTestService = async (
  mockTestId: string,
  questions: GeneratedQuestion[],
) => {
  try {
    if (questions.length === 0) return null;

    const questionDocs = await Promise.all(
      questions.map((q) =>
        questionsModel.create({
          text: q.text,
          options: q.options,
          source: "LLM",
          subject: q.subject,
          topic: q.topic,
          difficulty: q.difficulty,
          diagramType: q.diagramType,
          diagramUrl: q.diagramUrl,
          diagramDescription: q.diagramDescription,
        }),
      ),
    );

    const questionPayloads = questionDocs.map((q) => ({
      questionId: q._id,
      marks: 1,
      negativeMarks: 0,
    }));

    const updatedMockTest = await mockTestModel.findByIdAndUpdate(
      mockTestId,
      { $push: { questions: { $each: questionPayloads } } },
      { new: true }
    );

    return updatedMockTest;
  } catch (error: any) {
    throw new ApiError(
      error.message || "Failed to append questions to mock test",
      error.statusCode || 500,
    );
  }
};
