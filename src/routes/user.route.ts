import express from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { handleUserProfile } from "../controllers/user.controller.js";
import { asyncHandler } from "../middlewares/async-handler,middleware.js";

const router = express.Router();

router.get("/profile", authMiddleware, asyncHandler(handleUserProfile));

export default router;
