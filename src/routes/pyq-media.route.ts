import { Router } from "express";
import { pyqMediaDirectory } from "../config/pyq-media.js";
import { asyncHandler } from "../middlewares/async-handler.middleware.js";
import Question from "../models/questions.model.js";
import { ApiError } from "../utils/ApiError.js";

const router = Router();

router.get("/:paper/:filename", asyncHandler(async (req, res) => {
  const { paper, filename } = req.params;
  if (!/^[a-z0-9_-]+$/i.test(paper) || !/^q\d+-asset-\d+-[a-f0-9]{10}\.png$/.test(filename)) {
    throw new ApiError("Diagram not found", 404);
  }

  // Serve the image references already published with verified questions.
  // The scraper's source crops and review pages can contain handwritten answers.
  const path = paper + "/" + filename;
  const ref = "/media/pyq/" + path;
  const published = await Question.exists({
    isVerified: true,
    $or: [{ diagramRef: ref }, { "diagrams.ref": ref }],
  });
  if (!published) throw new ApiError("Diagram not found", 404);

  res.sendFile(path, { root: pyqMediaDirectory, dotfiles: "deny",
    headers: { "X-Content-Type-Options": "nosniff" } });
}));

export default router;
