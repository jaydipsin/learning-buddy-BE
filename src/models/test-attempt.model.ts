import mongoose from "mongoose";

const testAttemptSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    testId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MockTest",
    },

    questions: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Question",
      },
    ],

    answers: [
      {
        questionId: mongoose.Schema.Types.ObjectId,
        selectedOptionIndex: Number,
        isCorrect: {
          type: Boolean || null,
        },
        isSkipped: Boolean,
        markedForReview: Boolean,
        revision: Number,
      },
    ],

    subjectWisePerformance: [
      {
        subject: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Subject",
        },
        score: Number,
        timeTaken: Number,
        totalNumberOfQuestions: Number,
        attempted: Number,
        correct: Number,
        incorrect: Number,
        skipped: Number,
      },
    ],

    score: Number,
    result: mongoose.Schema.Types.Mixed,
    review: { type: mongoose.Schema.Types.Mixed, select: false },
    coachStatus: { type: String, enum: ["pending", "claimed", "ready", "fallback"] },
    coachNote: String,
    status: {
      type: String,
      enum: ["ready", "in-progress", "completed", "expired", "abandoned"],
      default: "in-progress",
    },

    timeTaken: Number, // seconds
    startedAt: Date,
    expiresAt: Date,
    submittedAt: Date,
  },
  { timestamps: true },
);


testAttemptSchema.index({ userId: 1, submittedAt: -1 });
testAttemptSchema.index({ status: 1, expiresAt: 1 });
testAttemptSchema.index({ coachStatus: 1, submittedAt: 1 }, { sparse: true });
testAttemptSchema.index({
  userId: 1,
  testId: 1,
  status: 1,
});

export default mongoose.model("TestAttempt", testAttemptSchema);
