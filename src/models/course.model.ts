import mongoose from "mongoose";

const courseSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    questionCount: { type: Number, default: 20 },
    totalMarks: { type: Number, default: 100 },
    testDuration: { type: Number, default: 1800 }, // in seconds
    correctMarks: { type: Number, default: 4, min: 0.01 },
    negativeMarks: { type: Number, default: 1, min: 0 },
  },
  { timestamps: true },
);

export interface ICourse extends mongoose.Document {
  name: string;
  questionCount: number;
  totalMarks: number;
  testDuration: number; // in seconds
  correctMarks?: number;
  negativeMarks?: number;
}

const Course = mongoose.model<ICourse>("Course", courseSchema);

export default Course;
