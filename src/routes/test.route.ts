import express from "express";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { generateMockTest } from "../controllers/ai.controller.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { generateQuestionValidator } from "../validators/generate-question.validator.js";
import { validate } from "../middlewares/validate.middleware.js";

const router = express.Router();

router.post(
  "/generate-mock-test",
  validate(generateQuestionValidator),
  asyncHandler(generateMockTest),
);

export default router;
