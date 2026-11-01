import express from "express";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import {
  handleCompleteProfile,
  handleGetProfile,
  handleUpdateProfile,
} from "../controllers/user-profile.controller.js";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { completeProfileValidator } from "../validators/complete-profile.validator.js";
import { profileUpdateValidator } from "../validators/profile.validator.js";
const router = express.Router()

router.get("/profile", asyncHandler(handleGetProfile));
router.patch("/profile", validate(profileUpdateValidator), asyncHandler(handleUpdateProfile));
router.put("/complete-profile", validate(completeProfileValidator), asyncHandler(handleCompleteProfile));

export default router;
