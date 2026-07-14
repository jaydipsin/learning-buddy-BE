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
    status: {
      type: String,
      enum: ["in-progress", "completed", "abandoned"],
      default: "in-progress",
    },

    timeTaken: Number, // seconds
    startedAt: Date,
    submittedAt: Date,
  },
  { timestamps: true },
);


testAttemptSchema.index({
  userId: 1,
  testId: 1,
  status: 1,
});

export default mongoose.model("TestAttempt", testAttemptSchema);
