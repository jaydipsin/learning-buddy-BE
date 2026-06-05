import mongoose from "mongoose";

const mockTestSchema = new mongoose.Schema(
  {
    title: String,
    duration: Number, // in seconds

    totalMarks: Number,

    negativeMarking: {
      type: Number,
      default: 0,
    },

    specialInstructions: String,

    questions: [
      {
        questionId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Question",
        },
        marks: {
          type: Number,
          default: 1,
        },
        negativeMarks: {
          type: Number,
          default: 0,
        },
      },
    ],

    rating: {
      type: Number,
      default: 0,
    },
    sourceType: {
      type: String,
      enum: ["USER_CREATED", "PYQ_BASED", "ADMIN_CREATED"],
      required: true,
    },
    isPublic: {
      type: Boolean,
      default: true,
    },
    presetMeta: {
      examName: String, // "JEE Main"
      pyqQuestionsYear: [Number], // [2020, 2021, 2022]
    },
    course:{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: function () {
        return this.sourceType === "USER_CREATED";
      },
    },
  },
  { timestamps: true },
);

export default mongoose.model("MockTest", mockTestSchema);
