import { Router } from "express";
import mongoose from "mongoose";
import { pyqMediaDirectory } from "../config/pyq-media.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import Question from "../models/questions.model.js";
import TestAttempt from "../models/test-attempt.model.js";
import { MockTest } from "../models/mock-test.model.js";
import { ApiError } from "../utils/ApiError.js";

const router = Router();

function diagramPath(paper: string, filename: string) {
  if (!/^[a-z0-9_-]+$/i.test(paper) || !/^q\d+-asset-\d+-[a-f0-9]{10}\.png$/.test(filename)) {
    throw new ApiError("Diagram not found", 404);
  }
  return paper + "/" + filename;
}

router.get("/:paper/:filename", asyncHandler(async (req, res) => {
  // Serve the image references already published with verified questions.
  // The scraper's source crops and review pages can contain handwritten answers.
  const path = diagramPath(req.params.paper, req.params.filename);
  const ref = "/media/pyq/" + path;
  const published = await Question.exists({
    isVerified: true,
    $or: [{ diagramRef: ref }, { "diagrams.ref": ref }],
  });
  if (!published) throw new ApiError("Diagram not found", 404);

  res.sendFile(path, { root: pyqMediaDirectory, dotfiles: "deny",
    headers: { "X-Content-Type-Options": "nosniff" } });
}));

// Authenticated attempt media is separate from the public, live-bank route.
// Only snapshots created from eligible questions can retain withdrawn references.
export const attemptDiagram = asyncHandler(async (req, res) => {
  const path = diagramPath(req.params.paper, req.params.filename);
  const ref = "/media/pyq/" + path;
  const { attemptId } = req.params;
  if (!mongoose.isObjectIdOrHexString(attemptId)) throw new ApiError("Diagram not found", 404);
  const attempt = await TestAttempt.findOne({ _id: attemptId, userId: req.user._id,
    status: { $in: ["in-progress", "completed", "expired"] } }).select("testId questions").lean();
  if (!attempt) throw new ApiError("Diagram not found", 404);
  const test = await MockTest.findById(attempt.testId).select("+questionSnapshot").lean();
  if (!test) throw new ApiError("Diagram not found", 404);

  const allowed = Array.isArray(test.questionSnapshot)
    ? test.questionSnapshot.some(q => q.isVerified === true && attempt.questions.some(id => String(id) === String(q._id))
      && (q.diagramRef === ref || q.diagrams?.some(diagram => diagram.ref === ref)))
    : await Question.exists({ _id: { $in: attempt.questions }, isVerified: true,
      $or: [{ diagramRef: ref }, { "diagrams.ref": ref }] });
  if (!allowed) throw new ApiError("Diagram not found", 404);

  res.sendFile(path, { root: pyqMediaDirectory, dotfiles: "deny", cacheControl: false,
    headers: { "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
});

export default router;
