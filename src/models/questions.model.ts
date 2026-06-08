import mongoose from "mongoose";

const optionSchema = new mongoose.Schema(
  {
    label: {
      type: String,
      required: true, // A, B, C, D
    },
    text: {
      type: String,
      required: true,
    },
    isCorrect: {
      type: Boolean,
      required: true,
    },
  },
  { _id: false },
);

const questionSchema = new mongoose.Schema(
  {
    // Exam Context
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      index: true,
    },

    subject: {
      type: String,
      required: true,
      index: true,
    },

    topic: {
      type: String,
      required: true,
      index: true,
    },

    // PYQ Metadata
    pyqYear: {
      type: Number,
      index: true,
    },

    sourcePdf: String,

    sourcePage: String,

    // Question Content
    type: {
      type: String,
      enum: [
        "single_correct",
        "multiple_correct",
        "match_the_following",
        "passage_based",
      ],
      required: true,
    },

    text: {
      type: String,
      required: true,
    },

    explanation: String,

    // Diagram Support
    hasDiagram: {
      type: Boolean,
      default: false,
    },

    diagramRef: String,

    diagramDescription: String,

    // Options
    options: [optionSchema],

    // Special Question Types
    matchLists: mongoose.Schema.Types.Mixed,

    passageText: String,

    subQuestions: mongoose.Schema.Types.Mixed,

    // Scoring
    correctMarks: {
      type: Number,
      default: 4,
    },

    negativeMarks: {
      type: Number,
      default: 1,
    },

    // Classification
    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard"],
      default: "medium",
      index: true,
    },

    // Ownership
    sourceType: {
      type: String,
      enum: ["PYQ", "ADMIN", "USER"],
      default: "PYQ",
      index: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    isVerified: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

// Common mock generation queries
questionSchema.index({
  course: 1,
  subject: 1,
  topic: 1,
});

questionSchema.index({
  pyqYear: 1,
  difficulty: 1,
});

export default mongoose.model("Question", questionSchema);
