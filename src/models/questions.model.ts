import mongoose from "mongoose";

const questionSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: true,
      trim: true,
    },

    options: [
      {
        text: { type: String, required: true },
        isCorrect: { type: Boolean, default: false },
        mistakeCategory: {
          type: String,
          enum: ["calculation", "conceptual", "trap", "none"],
          default: "none",
        },
      },
    ],

    explanation: String,

    topic: {
      type: String,
      index: true,
    },

    subject: {
      type: String,
      index: true,
    },

    course: {
      type: String,
      index: true,
    },

    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard"],
      default: "medium",
    },

    diagramType: {
      type: String,
      enum: ["image", "none", "described"],
      default: "none",
    },

    diagramUrl: String,
    diagramDescription: String,

    // 🔥 Source
    source: {
      type: String,
      enum: ["PYQ", "LLM", "CURATED"],
      required: true,
    },

    pyqMeta: {
      questionNumber: Number, // e.g. Q12 in paper
      examName: String, // e.g. "JEE Main"
      examYear: Number, // e.g. 2023
      shift: String, // optional (morning/evening)
      subject: String, // Physics, Math, etc.
    },

    // 🔥 RAG
    embedding: [Number],

    // 🔥 Quality
    isVerified: {
      type: Boolean,
      default: false,
    },

    usageCount: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ["active", "inactive", "archived"],
      default: "active",
    },
  },
  { timestamps: true },
);

export default mongoose.model("Question", questionSchema);
