import mongoose, { Document } from "mongoose";

export interface IUser extends Document {
  googleId?: string;
  userName: string;
  avatar?: string;
  email: string;
  password?: string;
  refreshToken?: string;
  authSessionId?: string;
  resetToken?: string;
  resetTokenExpires?: Date;
  streak?: number;
  lastStudyDay?: number;
  recentStudyDays?: number[];
  longestStreak?: number;
  isUserVerified: boolean;
  // Updated course structure to match the new schema
  course: mongoose.Types.ObjectId[];
  airRank?: number; // Optional field to store AI-generated rank for the user on the basis of their overall performance across all topics
  activeCourse: mongoose.Types.ObjectId;

  role: "admin" | "student" | null;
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
      sparse: true,
      trim: true,
    },
    userName: {
      type: String,
      required: [true, "Username is required"],
      unique: true,
      trim: true,
      lowercase: true,
    },
    avatar: {
      type: String,
      trim: true,
      maxlength: 2048,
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
      required: function (this: any) {
        return !this.googleId;
      },
      minlength: 8,
      select: false, // Prevents password from being returned in queries by default
    },
    refreshToken: {
      type: String,
      select: false,
    },
    authSessionId: { type: String, select: false },
    resetToken: {
      type: String,
      select: false,
    },

    resetTokenExpires: {
      type: Date,
      select: false,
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
    mockTestGenerationVersion: {
      type: Number,
      select: false,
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
      enum: ["admin", "student", "ADMIN", "STUDENT", null],
      lowercase: true,
      trim: true,
    },
    streak: {
      type: Number,
      default: 0,
    },
    lastStudyDay: Number,
    recentStudyDays: { type: [Number], default: undefined },
    longestStreak: { type: Number, default: 0 },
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
        delete ret.googleId;
        delete ret.refreshToken;
        delete ret.authSessionId;
        delete ret.resetToken;
        delete ret.resetTokenExpires;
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
        delete ret.authSessionId;
        delete ret.resetToken;
        delete ret.resetTokenExpires;
        delete ret.__v;
        return ret;
      },
    },
  },
);

const User = mongoose.model<IUser>("User", userSchema);

export default User;
