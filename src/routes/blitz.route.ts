import { Router } from "express";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import { blitzConfiguration, blitzState } from "../services/blitz.service.js";
import { ApiError } from "../utils/ApiError.js";

const router = Router();
router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  if (req.user.role !== "student") return next(new ApiError("Blitz is available to students", 403));
  next();
});
router.get("/configuration", asyncHandler(async (req, res) => {
  const data = await blitzConfiguration(String(req.user._id), String(req.query.courseId ?? ""));
  res.json({ success: true, data });
}));
router.get("/state", asyncHandler(async (req, res) => {
  res.json({ success: true, data: await blitzState(String(req.user._id)) });
}));
router.get("/matches/:matchId", asyncHandler(async (req, res) => {
  res.json({ success: true, data: await blitzState(String(req.user._id), String(req.params.matchId)) });
}));
router.get("/matches/:matchId/result", asyncHandler(async (req, res) => {
  const data = await blitzState(String(req.user._id), String(req.params.matchId));
  if (data.phase !== "finished") throw new ApiError("Match result is unavailable", 409);
  res.json({ success: true, data });
}));

export default router;
