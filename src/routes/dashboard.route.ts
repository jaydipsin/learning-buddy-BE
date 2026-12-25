import express from "express";

import { getDashboardData } from "../controllers/dashboard.controller.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { chatWithAIMentor } from "../controllers/ai.controller.js";

const router = express.Router();

router.get("/", asyncHandler(getDashboardData));
router.post(
  "/chat-with-ai-mentor",
  asyncHandler(chatWithAIMentor),
);

export default router;
