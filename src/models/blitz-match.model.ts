import mongoose, { Schema, Types } from "mongoose";

export interface BlitzStats {
  correct: number;
  attempted: number;
  completionMs: number | null;
  status: string;
  averageCorrectMs?: number | null;
}

export interface BlitzPlayer {
  status: "matched" | "playing" | "finished" | "timed-out" | "forfeited";
  progress: number;
  completedAt?: number;
  disconnectedAt?: number;
}

export interface FrozenQuestion {
  sourceId: Types.ObjectId;
  version: number;
  fingerprint: string;
  subject: string;
  topicId?: string;
  prompt: string;
  options: string[];
  correctOption: number;
  explanation: string;
}

export interface BlitzAnswer {
  player: number;
  roundIndex: number;
  requestId: string;
  optionIndex: number;
  correct: boolean;
  acceptedAt: number;
  responseMs?: number;
}

export interface BlitzFinal {
  winner: number | null;
  noContest: boolean;
  forfeit?: boolean;
  reason: string;
  stats: BlitzStats[];
  reviewCount: number;
}

export interface BlitzGame {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  participantIds: Types.ObjectId[];
  names: string[];
  avatars?: string[];
  matchPoints?: number[];
  players: BlitzPlayer[];
  durationSeconds: number;
  rulesVersion: number;
  graceMs: number;
  phase: "countdown" | "active" | "decided" | "finished" | "canceled" | "abandoned";
  deadline?: number;
  startsAt: number;
  endsAt: number;
  winner?: number;
  questions: FrozenQuestion[];
  answers: BlitzAnswer[];
  final?: BlitzFinal;
  version: number;
  notifyPending: boolean;
}

const objectId = Schema.Types.ObjectId;
const question = new Schema<FrozenQuestion>({
  sourceId: objectId, version: Number, fingerprint: String, subject: String, topicId: String,
  prompt: String, options: [String], correctOption: Number, explanation: String,
}, { _id: false });
const answer = new Schema<BlitzAnswer>({
  player: Number, roundIndex: Number, requestId: String, optionIndex: Number,
  correct: Boolean, acceptedAt: Number,
}, { _id: false });
const player = new Schema<BlitzPlayer>({
  status: { type: String, enum: ["matched", "playing", "finished", "timed-out", "forfeited"], required: true },
  progress: { type: Number, min: 0, max: 10, required: true },
  completedAt: Number, disconnectedAt: Number,
}, { _id: false });
const stats = new Schema<BlitzStats>({
  correct: Number, attempted: Number, completionMs: Number, status: String, averageCorrectMs: Number,
}, { _id: false });
const final = new Schema<BlitzFinal>({
  winner: { type: Number, default: null }, noContest: Boolean, forfeit: Boolean, reason: String, stats: [stats], reviewCount: Number,
}, { _id: false });

const schema = new Schema<BlitzGame>({
  courseId: { type: objectId, required: true, immutable: true },
  participantIds: { type: [objectId], required: true, immutable: true,
    validate: (ids: Types.ObjectId[]) => ids.length === 2 && !ids[0].equals(ids[1]) },
  names: { type: [String], required: true, immutable: true },
  avatars: { type: [String], immutable: true, default: undefined },
  matchPoints: { type: [Number], immutable: true, default: undefined },
  players: { type: [player], default: () => Array.from({ length: 2 }, () => ({ status: "matched", progress: 0 })),
    validate: (players: BlitzPlayer[]) => players.length === 2 },
  durationSeconds: { type: Number, required: true, immutable: true },
  rulesVersion: { type: Number, default: 2, immutable: true },
  graceMs: { type: Number, required: true, immutable: true },
  phase: { type: String, enum: ["countdown", "active", "decided", "finished", "canceled", "abandoned"], required: true },
  deadline: Number, startsAt: { type: Number, required: true, immutable: true },
  endsAt: { type: Number, required: true, immutable: true },
  winner: { type: Number, enum: [0, 1], select: false },
  questions: { type: [question], required: true, immutable: true, select: false,
    validate: (questions: FrozenQuestion[]) => questions.length === 10 && new Set(questions.map(q => q.fingerprint)).size === 10 },
  answers: { type: [answer], default: [], select: false },
  final: { type: final, select: false },
  version: { type: Number, default: 1 },
  notifyPending: { type: Boolean, default: false },
}, { timestamps: true, collection: "blitzmatches" });

schema.index({ participantIds: 1, createdAt: -1 });
schema.index({ participantIds: 1, courseId: 1, phase: 1, createdAt: -1, _id: -1 });
schema.index({ deadline: 1 }, { partialFilterExpression: { deadline: { $exists: true } } });
schema.index({ notifyPending: 1 }, { partialFilterExpression: { notifyPending: true } });

export default mongoose.model<BlitzGame>("BlitzMatch", schema);
