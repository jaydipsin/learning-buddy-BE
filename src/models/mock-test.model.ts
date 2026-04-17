import mongoose from "mongoose";

const mockTestSchema = new mongoose.Schema(
  {
    title: String,

    type: {
      type: String,
      enum: ["CUSTOM", "PRESET"],
      required: true,
    },

    duration: Number, // in minutes
    timeTaken: Number, // in minutes
    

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

    presetMeta: {
      examName: String, // "JEE Main"
      pyqQuestionsYear: [Number], // [2020, 2021, 2022]
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true },
);

export default mongoose.model("MockTest", mockTestSchema);
