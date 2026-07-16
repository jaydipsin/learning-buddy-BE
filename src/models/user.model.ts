import mongoose, { Document } from "mongoose";

export interface IUser extends Document {
  googleId?: string;
  userName: string;
  email: string;
  password?: string;
  refreshToken?: string;
  resetToken?: string;
  organizationName: string;
  parentNumber: string;
  studentEmail?: string;
  organizationEmail?: string;
  streak?: number;
  isUserVerified: boolean;
  // Updated course structure to match the new schema
  course: mongoose.Types.ObjectId[];
  airRank?: number; // Optional field to store AI-generated rank for the user on the basis of their overall performance across all topics
  activeCourse: mongoose.Types.ObjectId;

  role: "admin" | "teacher" | "student" | "parent" | null;
  progress?: {
    accuracy: number;
    attempts: number;
    correctAnswers: number;
    wrongAnswers: number;
    lastAttempted: Date;
    weakTopics?: string[];
    pastMistakeTypes?: string[]; // NEW: To track the types of mistakes for better question generation
    airRank?: number; // Optional field to store AI-generated rank for the topic
  }[];
  isPremium: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

const userSchema = new mongoose.Schema(
  {
    googleId: {
      type: String,
      unique: true,
      trim: true,
    },
    userName: {
      type: String,
      required: [true, "Username is required"],
      unique: true,
      trim: true,
      lowercase: true,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^\S+@\S+\.\S+$/, "Please use a valid email address"],
    },
    isUserVerified: {
      type: Boolean,
      default: false,
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: 8,
      select: false, // Prevents password from being returned in queries by default
    },
    refreshToken: {
      type: String,
      select: false,
    },
    resetToken: {
      type: String,
      select: false,
    },
    organizationName: {
      type: String,
      trim: true,
    },
    parentNumber: {
      type: String,
    },
    studentEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },
    organizationEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },
    course: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Course",
      },
    ],
    activeCourse: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
    },
    progress: {
      type: [
        {
          // --- Core Metrics ---
          attempts: { type: Number, default: 0 },
          correctAnswers: { type: Number, default: 0 },
          wrongAnswers: { type: Number, default: 0 },
          accuracy: { type: Number, default: 0 }, // e.g., 75.5
          lastAttempted: { type: Date, default: Date.now },

          // --- LLM Context Metrics (NEW) ---
          // Track *why* they fail so Groq can generate better questions
          mistakeBreakdown: {
            calculationErrors: { type: Number, default: 0 },
            conceptualErrors: { type: Number, default: 0 },
            timeManagement: { type: Number, default: 0 }, // e.g., Unattempted due to time
          },
        },
      ],
      default: [],
    },
    role: {
      type: String,
      enum: ["admin", "teacher", "student", "parent", null], // Example: restricts roles to specific values
    },
    streak: {
      type: Number,
      default: 0,
    },
    isPremium: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    // Applies the transformation when converting to JSON (API responses)
    toJSON: {
      transform: (doc, ret) => {
        delete ret.password;
        delete ret.refreshToken;
        delete ret.resetToken;
        delete ret.__v; 
        return ret;
      },
    },
    // Applies the transformation when converting to a plain JS object
    toObject: {
      transform: (doc, ret) => {
        delete ret.password;
        delete ret.googleId;
        delete ret.refreshToken;
        delete ret.resetToken;
        delete ret.__v; 
        return ret;
      },
    },
  },
);

const User = mongoose.model<IUser>("User", userSchema);

export default User;
