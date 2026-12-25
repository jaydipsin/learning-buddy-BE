import express from "express";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import {
  completeAttempt,
  getActiveAttempt,
  getActiveJob,
  getAttemptQuestions,
  getTestConfiguration,
  startMockTest,
  startAttempt,
  submitAnswer,
} from "../controllers/mock-test.controller.js";
import {
  getMockTestGenerationJobStatus,
  streamMockTestGeneration,
} from "../controllers/mock-test-sse.controller.js";

import { readResult } from "../services/attempt-result.service.js";
import { attemptDiagram } from "./pyq-media.route.js";

const router = express.Router();

router.get("/configuration", asyncHandler(getTestConfiguration));

router.post("/generate-mock-test", asyncHandler(startMockTest));
router.get("/mock-test-jobs/active", asyncHandler(getActiveJob));

router.get(
  "/mock-test-jobs/:jobId",
  asyncHandler(getMockTestGenerationJobStatus),
);

router.get(
  "/mock-test-jobs/:jobId/events",
  asyncHandler(streamMockTestGeneration),
);

router.get("/attempts/active", asyncHandler(getActiveAttempt));
router.get("/attempts/:attemptId/questions", asyncHandler(getAttemptQuestions));
router.get("/attempts/:attemptId/diagrams/:paper/:filename", attemptDiagram);
router.get("/attempts/:attemptId/result", asyncHandler(async (req, res) => {
  const data = await readResult(String(req.params.attemptId), String(req.user._id));
  res.set("Cache-Control", "no-store").json({ success: true, data });
}));
router.post("/attempts/:attemptId/complete", asyncHandler(completeAttempt));
router.post("/attempts/:attemptId/start", asyncHandler(startAttempt));

router.patch("/submit-answer/:attemptId", asyncHandler(submitAnswer));


export default router;
