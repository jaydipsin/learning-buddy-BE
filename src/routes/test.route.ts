import express from "express";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { getMockTest } from "../controllers/mock-test.controller.js";

const router = express.Router();

router.post(
  "/generate-mock-test",
  asyncHandler(getMockTest),
);

export default router;
