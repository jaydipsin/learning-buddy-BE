import mongoose, { model } from "mongoose";

const mockTestQuestionSchema = new mongoose.Schema(
  {
    questionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Question",
      required: true,
    },

    marks: {
      type: Number,
      default: 4,
    },

    negativeMarks: {
      type: Number,
      default: 1,
    },
  },
  { _id: false },
);

const mockTestSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
    },

    description: String,

    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      index: true,
    },

    duration: {
      type: Number, // seconds
      required: true,
    },

    totalMarks: {
      type: Number,
      required: true,
    },

    questions: {
      type: [mockTestQuestionSchema],
      validate: {
        validator: (questions: unknown[]) => questions.length > 0,
        message: "Mock test must contain at least one question",
      },
    },

    sourceType: {
      type: String,
      enum: ["PYQ_BASED", "USER_CREATED", "ADMIN_CREATED"],
      required: true,
    },
    // Store the exact question content and key used for this test, privately.
    questionSnapshot: { type: mongoose.Schema.Types.Mixed, select: false },

    isPublic: {
      type: Boolean,
      default: false,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    presetMeta: {
      mode: { type: String, enum: ["quick", "subject", "year", "full", "mistakes"] },
      sourceAttemptId: { type: mongoose.Schema.Types.ObjectId, ref: "TestAttempt" },
      benchmarkPaper: String,
      pyqYears: [Number],

      subjects: [String],

      topics: [String],

      difficulty: {
        type: String,
        enum: ["easy", "medium", "hard", "adaptive"],
      },

      questionCount: Number,
    },

    specialInstructions: String,
  },
  {
    timestamps: true,
  },
);

mockTestSchema.index({ title: "text" });
mockTestSchema.index({ course: 1, isPublic: 1, sourceType: 1 });
mockTestSchema.index({ "presetMeta.pyqYears": 1 });
mockTestSchema.index({ "presetMeta.subjects": 1 });
mockTestSchema.index({ "presetMeta.topics": 1 });
mockTestSchema.index({ "presetMeta.difficulty": 1 });

const mockTestTimerSchema = new mongoose.Schema(
  {
    attemptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TestAttempt",
      required: true,
    },
    // We store the exact target time when the test must end
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true },
);

mockTestTimerSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });


export const MockTest = mongoose.model("MockTest", mockTestSchema);


export const MockTestTimer = mongoose.model("MockTestTimer", mockTestTimerSchema);
