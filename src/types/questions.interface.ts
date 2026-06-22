import { Document, Types } from "mongoose";

export interface IOption {
  label: string; // A, B, C, D
  text: string;
  isCorrect: boolean;
}

export type QuestionType =
  | "single_correct"
  | "multiple_correct"
  | "match_the_following"
  | "passage_based";

export interface IQuestion extends Document {
  course: Types.ObjectId;
  subject: string;
  topic: string;
  pyqYear?: number;
  sourcePdf?: string;
  sourcePage?: string;
  type: QuestionType;
  text: string;
  explanation?: string;
  hasDiagram: boolean;
  diagramRef?: string;
  diagramDescription?: string;
  options: IOption[];
  matchLists?: any;
  passageText?: string;
  subQuestions?: any;
  correctMarks: number;
  negativeMarks: number;
  difficulty: "easy" | "medium" | "hard";
  sourceType: "PYQ" | "ADMIN" | "USER";
  createdBy?: Types.ObjectId;
  isVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}
