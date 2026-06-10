import mongoose from "mongoose";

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

    isPublic: {
      type: Boolean,
      default: false,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    presetMeta: {
      pyqYears: [Number],

      subjects: [String],

      topics: [String],

      difficulty: {
        type: String,
        enum: ["easy", "medium", "hard"],
      },

      questionCount: Number,
    },

    specialInstructions: String,
  },
  {
    timestamps: true,
  },
);

mockTestSchema.index({
  course: 1,
  isPublic: 1,
});

export default mongoose.model("MockTest", mockTestSchema);
