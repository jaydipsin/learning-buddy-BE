import { Document, Types } from "mongoose";
import { TEST_CREATION_SOURCE_TYPE } from "./global.enums.js";
import { Request } from "express";

export interface IMockTestQuestion {
  questionId: Types.ObjectId;
  marks: number;
  negativeMarks: number;
}

export interface IPresetMeta {
  mode?: MockTestMode;
  sourceAttemptId?: Types.ObjectId;
  benchmarkPaper?: string;
  pyqYears?: number[];
  subjects?: string[];
  topics?: string[];
  difficulty?: string;
  questionCount?: number;
}

export interface IMockTest extends Document {
  title: string;
  description?: string;
  course: Types.ObjectId;
  duration: number; // in seconds
  totalMarks: number;
  questions: IMockTestQuestion[];
  sourceType: TEST_CREATION_SOURCE_TYPE;
  isPublic: boolean;
  createdBy?: Types.ObjectId;
  presetMeta: IPresetMeta;
  specialInstructions?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IGenerateMockTestPayload {
  courseId: string;
  benchmarkPaper?: string;
  mode?: MockTestMode;
  sourceAttemptId?: string;
  requestId?: string;
  subject?: string | string[];
  topic?: string;
  pyqYears?: number[];
  difficulty?: string;
  questionCount?: number;
  isPublic: boolean;
  sourceType: TEST_CREATION_SOURCE_TYPE;
  userId: string;
}
export interface IGenerateMockTestPayloadReq
  extends Request, IGenerateMockTestPayload {}

export interface IGenerateMockTestResponse {
  success: boolean;
  data: Types.ObjectId[];
  count: number;
  attemptId: Types.ObjectId | null;
  id: Types.ObjectId;
}

export type MockTestGenerationJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed";

export type MockTestMode = "quick" | "year" | "subject" | "full" | "mistakes";
export type IMockTestGenerationJobPayload = IGenerateMockTestPayload;

export interface IMockTestGenerationJobResponse {
  jobId: Types.ObjectId;
  status: MockTestGenerationJobStatus;
  progress: number;
  stage?: string;
  questionIds?: Types.ObjectId[];
  mockTestId?: Types.ObjectId;
  attemptId?: Types.ObjectId;
  error?: string;
}
