import { Request, Response } from "express";
import {
  generateMockTest,
  submitAnswerService,
} from "../services/mock-test.service.js";
import {
  IGenerateMockTestPayloadReq,
  IGenerateMockTestResponse,
} from "../types/mock-test.interface.js";
import { TEST_CREATION_SOURCE_TYPE } from "../types/global.enums.js";

export const getMockTest = async (
  req: IGenerateMockTestPayloadReq,
  res: Response,
) => {
  const { courseId, subject, pyqYears, difficulty, isPublic } = req.body;
  let testAttempt = null;
  // Logic to fetch mock test based on the provided parameters
  const isAdmin = req.user?.role === "admin";

  const mockTest: IGenerateMockTestResponse = await generateMockTest({
    courseId,
    subject,
    pyqYears,
    difficulty,
    isPublic,
    sourceType: TEST_CREATION_SOURCE_TYPE.ADMIN_CREATED
      ? TEST_CREATION_SOURCE_TYPE.ADMIN_CREATED
      : TEST_CREATION_SOURCE_TYPE.USER_CREATED,
    userId: req.user._id,
  });

  return res.status(200).json(mockTest);
};

// Submit the single question answer and return the next question
export const submitAnswer = async (req: Request, res: Response) => {
  const { attemptId } = req.params;
  const { testId, questionId, answer } = req.body;
  // Logic to save the answer and fetch the next question based on the attemptId and questionId
  const submittedAnswer = await submitAnswerService(
    attemptId as string,
    testId,
    questionId,
    answer,
  );

  return res.status(200).json({
    success: true,
    data: submittedAnswer,
  });
};

export const submitTest = async (req: Request, res: Response) => {
  const { attemptId } = req.params;

  // Logic to mark the test attempt and generate the ai based performance analysis and recommendations

  // Logic to mark the test attempt as completed, calculate final score, and return results
  return res.status(200).json({
    success: true,
    message: "Test submitted successfully",
  });
};
