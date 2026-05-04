import mongoose from "mongoose";

const chatSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    sessionId: {
      type: String,
      required: true,
    },
    isActive: { type: Boolean, default: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }, // TTL Index
    courseType: {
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
const ChatSession = mongoose.model("ChatSession", chatSchema);
export default ChatSession;
