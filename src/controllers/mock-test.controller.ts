import { Request, Response } from "express";
import { z } from "zod";
import {
  completeAttemptService,
  createMockTestGenerationJob,
  getActiveAttemptService,
  getAttemptQuestionsService,
  getActiveGenerationJob,
  startAttemptService,
  submitAnswerService,
} from "../services/mock-test.service.js";
import { TEST_CREATION_SOURCE_TYPE } from "../types/global.enums.js";
import { ApiError } from "../utils/ApiError.js";
import { getQuestionConfiguration } from "../services/question-inventory.service.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid ID");
const generateRequest = z.object({
  courseId: objectId,
  benchmarkPaper: z.string().trim().min(1).optional(),
  mode: z.enum(["quick", "year", "subject", "full", "mistakes"]).optional(),
  sourceAttemptId: objectId.optional(),
  requestId: z.uuid().optional(),
  subject: z.union([z.string().trim().min(1), z.array(z.string().trim().min(1)).min(1)]).optional(),
  topic: z.string().trim().min(1).optional(),
  pyqYears: z.array(z.number().int().min(1900).max(2100)).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  questionCount: z.number().int().min(1).max(180).optional(),
  isPublic: z.boolean().default(false),
});
const saveAnswerRequest = z.object({
  testId: objectId,
  questionId: objectId,
  answer: z.union([z.string().trim().min(1), z.number().int().nonnegative(), z.null()]).optional(),
  skipped: z.boolean().default(false),
  markedForReview: z.boolean().optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
}).refine((data) => data.skipped || data.answer !== undefined, "Select an answer");

export const startMockTest = async (req: Request, res: Response) => {
  const result = generateRequest.safeParse(req.body);
  if (!result.success) throw new ApiError(result.error.issues[0].message, 400);
  const isAdmin = req.user?.role === "admin";

  const job = await createMockTestGenerationJob({
    ...result.data,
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

export const getTestConfiguration = async (req: Request, res: Response) => {
  const courseId = objectId.safeParse(req.query.courseId);
  if (!courseId.success) throw new ApiError("Invalid course ID", 400);
  const source = objectId.optional().safeParse(req.query.sourceAttemptId);
  if (!source.success) throw new ApiError("Invalid source attempt ID", 400);
  const data = await getQuestionConfiguration(courseId.data, String(req.user._id), source.data);
  return res.set("Cache-Control", "no-store").json({ success: true, data });
};

export const submitAnswer = async (req: Request, res: Response) => {
  const { attemptId } = req.params;
  const result = saveAnswerRequest.safeParse(req.body);
  if (!result.success) throw new ApiError(result.error.issues[0].message, 400);
  const { testId, questionId, answer, skipped, markedForReview, expectedRevision } = result.data;
  const submittedAnswer = await submitAnswerService(
    attemptId as string,
    req.user._id,
    testId,
    questionId,
    answer,
    skipped,
    markedForReview,
    expectedRevision,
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

  return res.set("Cache-Control", "no-store").status(200).json({ success: true, data });
};

export const getActiveAttempt = async (req: Request, res: Response) => {
  const data = await getActiveAttemptService(String(req.user._id));
  return res.set("Cache-Control", "no-store").status(200).json({ success: true, data });
};

export const completeAttempt = async (req: Request, res: Response) => {
  const data = await completeAttemptService(String(req.params.attemptId), String(req.user._id));
  return res.status(200).json({ success: true, data });
};

export const getActiveJob = async (req: Request, res: Response) => {
  const data = await getActiveGenerationJob(String(req.user._id));
  return res.set("Cache-Control", "no-store").json({ success: true, data });
};

export const startAttempt = async (req: Request, res: Response) => {
  const data = await startAttemptService(String(req.params.attemptId), String(req.user._id));
  return res.set("Cache-Control", "no-store").json({ success: true, data });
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
