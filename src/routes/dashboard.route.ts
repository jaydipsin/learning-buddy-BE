import express from "express";

import { authMiddleware } from "../middlewares/auth.middleware.js";
import { getDashboardData } from "../controllers/dashboard.controller.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { chatWithAIMentor } from "../controllers/ai.controller.js";

const router = express.Router();

router.get("/", authMiddleware, asyncHandler(getDashboardData));
router.post(
  "/chat-with-ai-mentor",
  authMiddleware,
  asyncHandler(chatWithAIMentor),
);

export default router;
