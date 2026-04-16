import mongoose from "mongoose";

const generatedQuestionSchema = new mongoose.Schema(
  {
    text: String,

    options: [
      {
        text: String,
        isCorrect: Boolean,
      },
    ],

    explanation: String,

    topic: String,
    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard"],
      default: "medium",
    },

    // simple diagram support (optional for now)
    diagramType: {
      type: String,
      enum: ["none", "described"],
      default: "none",
    },

    diagramDescription: String,

    // 🔥 MUST KEEP THESE
    isVerified: {
      type: Boolean,
      default: false,
    },

    status: {
      type: String,
      enum: ["active", "promoted", "archived"],
      default: "active",
    },
    // For future
    // promotedToQuestionId: {
    //   type: mongoose.Schema.Types.ObjectId,
    //   ref: "Question",
    // },
  },
  { timestamps: true },
);
