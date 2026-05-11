import mongoose from "mongoose";

const courseSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

export interface ICourse extends mongoose.Document {
  name: string;
}

const Course = mongoose.model<ICourse>("Course", courseSchema);

export default Course;
