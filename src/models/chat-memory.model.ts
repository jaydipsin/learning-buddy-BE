import mongoose from "mongoose";

// One durable note per student and course. ChatSession retains its separate TTL.
const chatMemorySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  course: { type: mongoose.Schema.Types.ObjectId, required: true },
  revision: { type: Number, default: 0 },
  language: { type: String, enum: ["auto", "English", "Hindi", "Hinglish"], default: "auto" },
  style: { type: String, enum: ["auto", "hint", "steps", "quick"], default: "auto" },
  goal: { type: String, maxlength: 100, default: "" },
  minutes: { type: Number, min: 1, max: 1440, default: null },
  topic: { type: String, maxlength: 100, default: "" },
  stickingPoint: { type: String, maxlength: 160, default: "" },
  nextStep: { type: String, maxlength: 180, default: "" },
}, { timestamps: true });
chatMemorySchema.index({ userId: 1, course: 1 }, { unique: true });

export default mongoose.model("ChatMemory", chatMemorySchema);
