import mongoose from "mongoose";

const courseSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    questionCount: { type: Number, default: 20 },
    totalMarks: { type: Number, default: 100 },
    timeLimit: { type: Number, default: 1800 }, // in seconds
  },
  { timestamps: true },
);

export interface ICourse extends mongoose.Document {
  name: string;
  questionCount: number;
  totalMarks: number;
  timeLimit: number; // in seconds
}

const Course = mongoose.model<ICourse>("Course", courseSchema);

export default Course;
