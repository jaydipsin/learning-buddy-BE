import express from "express";

import { getDashboardData } from "../controllers/dashboard.controller.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { chatHistory, chatWithAIMentor, clearChatMemory, updateChatMemory } from "../controllers/ai.controller.js";
import { editMemory, memoryVersion } from "../services/chat-memory.service.js";
import { validate } from "../middlewares/validate.middleware.js";
import { chatRequest } from "../services/chat.service.js";

const router = express.Router();

router.get("/", asyncHandler(getDashboardData));
router.get("/chat-with-ai-mentor", asyncHandler(chatHistory));
router.put("/chat-with-ai-mentor/memory", validate(editMemory), asyncHandler(updateChatMemory));
router.delete("/chat-with-ai-mentor/memory", validate(memoryVersion), asyncHandler(clearChatMemory));
router.post(
  "/chat-with-ai-mentor",
  validate(chatRequest),
  asyncHandler(chatWithAIMentor),
);

export default router;
