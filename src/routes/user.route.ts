import express from "express";
import { handleStudyStreak, handleUserProfile } from "../controllers/user.controller.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";

const router = express.Router();

router.get("/profile", asyncHandler(handleUserProfile));
router.get("/streak", asyncHandler(handleStudyStreak));

export default router;
