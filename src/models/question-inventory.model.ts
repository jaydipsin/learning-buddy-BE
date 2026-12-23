import mongoose from "mongoose";

// One replaceable, derived snapshot per course. Question documents remain the source of truth.
const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: "Course" },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
  unverifiedQuestions: { type: Number, required: true },
  updatedAt: { type: Date, required: true },
}, { versionKey: false });

export default mongoose.model("QuestionInventory", schema);
