import { Document, Types } from "mongoose";

export interface ISubmittedAnswer {
  questionId: Types.ObjectId;
  selectedOptionIndex?: number;
  isCorrect: boolean | null;
  isSkipped: boolean;
}

export interface ISubjectPerformance {
  subject: Types.ObjectId;
  score: number;
  timeTaken: number; // in seconds
  totalNumberOfQuestions: number;
  attempted: number;
  correct: number;
  incorrect: number;
  skipped: number;
}

export type AttemptStatus = "in-progress" | "completed" | "expired" | "abandoned";

export interface ITestAttempt extends Document {
  userId?: Types.ObjectId;
  testId: Types.ObjectId;
  course: Types.ObjectId;
  questions: Types.ObjectId[];
  answers: ISubmittedAnswer[];
  subjectWisePerformance: ISubjectPerformance[];
  score?: number;
  status: AttemptStatus;
  timeTaken?: number; // in seconds
  startedAt: Date;
  submittedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ISubmitAnswerPayload {
  testId: string;
  questionId: string;
  answer: string; // can be string or option label or index representation
  skipped?: boolean;
}

export interface ISubmitAnswerResponse {
  success: boolean;
  data: Omit<ISubmittedAnswer, "isCorrect">;
}
