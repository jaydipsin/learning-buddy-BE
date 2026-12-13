import { Request, Response } from "express";
import {
  createMockTestGenerationJob,
  getAttemptQuestionsService,
  submitAnswerService,
} from "../services/mock-test.service.js";
import { TEST_CREATION_SOURCE_TYPE } from "../types/global.enums.js";

export const startMockTest = async (req: Request, res: Response) => {
  const { courseId, subject, topic, pyqYears, difficulty, isPublic = false } = req.body;
  const isAdmin = req.user?.role === "admin";

  const job = await createMockTestGenerationJob({
    courseId,
    subject,
    topic,
    pyqYears,
    difficulty,
    isPublic,
    sourceType: isAdmin
      ? TEST_CREATION_SOURCE_TYPE.ADMIN_CREATED
      : TEST_CREATION_SOURCE_TYPE.USER_CREATED,
    userId: req.user._id,
  });

  return res.status(202).json({
    success: true,
    data: job,
  });
};

export const submitAnswer = async (req: Request, res: Response) => {
  const { attemptId } = req.params;
  const { testId, questionId, answer, skipped } = req.body;
  const submittedAnswer = await submitAnswerService(
    attemptId as string,
    req.user._id,
    testId,
    questionId,
    answer,
    skipped,
  );

  return res.status(200).json({
    success: true,
    data: submittedAnswer,
  });
};

export const getAttemptQuestions = async (req: Request, res: Response) => {
  const data = await getAttemptQuestionsService(
    String(req.params.attemptId),
    String(req.user._id),
  );

  return res.status(200).json({ success: true, data });
};

// export const submitTest = async (req: Request, res: Response) => {
//   const { attemptId } = req.params;
//   const userId = req.user._id;
//   const result = await submitTestService(attemptId as string, userId);

//   return res.status(200).json({
//     success: true,
//     message: "Test submitted successfully",
//     data: result,
//   });
// };

// export const getTestResult = async (req: Request, res: Response) => {
//   const { attemptId } = req.params;
//   const userId = req.user._id;
//   const result = await getTestResultService(attemptId as string, userId);

//   return res.status(200).json({
//     success: true,
//     data: result,
//   });
// };
