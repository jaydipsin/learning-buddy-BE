import mongoose from "mongoose";
import Course from "./course.model.js";

const chatSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    isActive: { type: Boolean, default: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }, // TTL Index
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    messages: [
      {
        role: {
          type: String,
          enum: ["user", "assistant"],
          required: true,
        },
        content: {
          type: String,
          required: true,
        },
        timestamp: {
          type: Date,
          default: Date.now,
        },
      },
    ],
  },
  { timestamps: true },
);

chatSchema.index({ userId: 1, isActive: 1, course: 1 })

const ChatSession = mongoose.model("ChatSession", chatSchema);
export default ChatSession;
