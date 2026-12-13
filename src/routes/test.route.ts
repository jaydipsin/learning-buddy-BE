import express from "express";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import {
  getAttemptQuestions,
  startMockTest,
  submitAnswer,
} from "../controllers/mock-test.controller.js";
import {
  getMockTestGenerationJobStatus,
  streamMockTestGeneration,
} from "../controllers/mock-test-sse.controller.js";

const router = express.Router();

router.post("/generate-mock-test", asyncHandler(startMockTest));

router.get(
  "/mock-test-jobs/:jobId",
  asyncHandler(getMockTestGenerationJobStatus),
);

router.get(
  "/mock-test-jobs/:jobId/events",
  asyncHandler(streamMockTestGeneration),
);

router.get("/attempts/:attemptId/questions", asyncHandler(getAttemptQuestions));

router.patch("/submit-answer/:attemptId", asyncHandler(submitAnswer));


export default router;
