import express from "express";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import {
  getMockTest,
  submitAnswer,
} from "../controllers/mock-test.controller.js";

const router = express.Router();

router.post("/generate-mock-test", asyncHandler(getMockTest));

router.patch("/submit-answer/:attemptId", asyncHandler(submitAnswer));

// router.patch("/submit-test/:attemptId", asyncHandler(submitTest));

export default router;
