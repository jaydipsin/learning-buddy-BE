import mongoose, { type ClientSession } from "mongoose";
import TestAttempt from "../models/test-attempt.model.js";
import { MockTest } from "../models/mock-test.model.js";
import Question from "../models/questions.model.js";
import { ApiError } from "../utils/ApiError.js";
import { compareE1, matchesE1, fingerprint } from "./historical-rank.js";

export interface Counts {
  correct: number; incorrect: number; unanswered: number; marks: number; maximum: number;
}
export interface Group extends Counts { subject: string; topic?: string }
export interface Result extends Counts {
  version: number; paperVersionId: string; title: string; format: string; duration: number;
  courseId: string; subjects: Group[]; topics: Group[]; percent: number;
  benchmark: ReturnType<typeof compareE1> | null;
}
interface Item {
  _id: mongoose.Types.ObjectId; subject: string; topic?: string; text: string; passageText?: string;
  options: { label: string; text: string; isCorrect: boolean }[];
  diagrams?: { ref: string; description?: string }[]; diagramRef?: string; diagramDescription?: string;
  explanation?: string; importId?: string; sourceQuestionNumber?: string; isVerified?: boolean;
  pyqYear?: number; normalization?: { contentHash?: string; bookletCode?: string };
}
type Id = mongoose.Types.ObjectId;
interface Answer { questionId?: Id; selectedOptionIndex?: number; isCorrect?: boolean; isSkipped?: boolean }
const empty = (): Counts => ({ correct: 0, incorrect: 0, unanswered: 0, marks: 0, maximum: 0 });
export const percent = (n: number, d: number) => d ? Math.round(n * 10000 / d) / 100 : null;

function group(groups: Map<string, Group>, subject: string, topic?: string) {
  const key = JSON.stringify([subject, topic]);
  if (!groups.has(key)) groups.set(key, { subject, topic, ...empty() });
  return groups.get(key)!;
}

export function gradeAttempt(ids: Id[], answers: Answer[], test: {
  title: string; duration: number; course: Id;
  questions: { questionId: Id; marks?: number; negativeMarks?: number }[];
}, documents: Item[]) {
  const items = new Map(documents.map(q => [String(q._id), q]));
  const slots = new Map(test.questions.map(q => [String(q.questionId), q]));
  const responses = new Map(answers.map(a => [String(a.questionId), a]));
  const subjects = new Map<string, Group>(), topics = new Map<string, Group>();
  const total = empty(), versions: string[] = [];
  let eligible = ids.length === 180 && test.duration === 10800;
  if (!ids.length || new Set(ids.map(String)).size !== ids.length) return null;
  const review = [];
  for (const id of ids.map(String)) {
    const q = items.get(id), slot = slots.get(id), answer = responses.get(id);
    if (!q || !slot || !q.options?.length) return null;
    const marks = slot.marks ?? 4, penalty = slot.negativeMarks ?? 1;
    if (!Number.isFinite(marks) || !Number.isFinite(penalty) || marks <= 0 || penalty < 0) return null;
    const selected = answer && !answer.isSkipped ? q.options[answer.selectedOptionIndex] : undefined;
    if (answer && !answer.isSkipped && (!selected || typeof answer.isCorrect !== "boolean")) return null;
    const outcome = !selected ? "unanswered" : answer.isCorrect ? "correct" : "incorrect";
    const earned = outcome === "correct" ? marks : outcome === "incorrect" ? -penalty : 0;
    const groups = [total, group(subjects, q.subject)];
    if (q.topic && !/^(general|unclassified|unknown)$/i.test(q.topic.trim())) groups.push(group(topics, q.subject, q.topic));
    for (const g of groups) { g[outcome]++; g.marks += earned; g.maximum += marks; }
    const correctLabels = q.options.filter(o => o.isCorrect).map(o => o.label);
    const keyMatches = !selected || answer.isCorrect === selected.isCorrect;
    const revision = q.normalization?.contentHash ?? fingerprint([q.text, JSON.stringify(q.options)]);
    versions.push(JSON.stringify([q.importId || id, revision, correctLabels, marks, penalty]));
    eligible &&= marks === 4 && penalty === 1 && keyMatches;
    review.push({
      id, prompt: q.text, subject: q.subject, passageText: q.passageText,
      options: q.options.map(({ label, text }) => ({ label, text })),
      diagrams: q.diagrams?.length ? q.diagrams : q.diagramRef ? [{ ref: q.diagramRef, description: q.diagramDescription }] : [],
      outcome, selected: selected?.label ?? null, correctLabels: keyMatches ? correctLabels : [],
      explanation: keyMatches ? q.explanation : null, marks: earned,
    });
  }
  eligible &&= matchesE1(documents);
  const years = new Set(documents.map(q => q.pyqYear).filter(Boolean));
  const format = eligible ? "NEET 2020 E1 full paper" : subjects.size === 1 ? [...subjects.values()][0].subject + " practice"
    : years.size > 1 ? "Mixed-year practice" : "Mixed-subject practice";
  const result: Result = {
    version: 1, paperVersionId: fingerprint([...versions, String(test.course), String(test.duration)]),
    title: test.title, duration: test.duration, courseId: String(test.course), format, ...total,
    percent: percent(total.marks, total.maximum), subjects: [...subjects.values()], topics: [...topics.values()],
    benchmark: eligible ? compareE1(total.marks) : null,
  };
  return { result, review };
}

// The close operation freezes the answers first. Every caller thereafter grades
// the same immutable submission; the conditional write publishes one result.
export async function ensureResult(attemptId: string, userId: string, session: ClientSession | null = null, coach = false) {
  const owner = { _id: attemptId, userId, status: { $in: ["completed", "expired"] } };
  const attempt = await TestAttempt.findOne(owner).session(session).lean();
  if (!attempt || attempt.result || attempt.score != null) return attempt;
  const test = await MockTest.findById(attempt.testId).session(session).lean();
  if (!test) return attempt;
  const items = await Question.find({ _id: { $in: attempt.questions } })
    .select("text passageText subject topic options diagrams diagramRef diagramDescription explanation importId sourceQuestionNumber normalization.contentHash pyqYear isVerified")
    .session(session).lean<Item[]>();
  const scored = gradeAttempt(attempt.questions, attempt.answers, test, items);
  if (!scored) return attempt;
  return await TestAttempt.findOneAndUpdate({ ...owner, result: { $exists: false }, score: null },
    { $set: { ...scored, score: scored.result.percent, coachStatus: (coach || attempt.coachStatus === "pending") ? "pending" : "fallback" } },
    { returnDocument: "after", session }).lean() ?? await TestAttempt.findOne(owner).session(session).lean();
}

export async function readResult(attemptId: string, userId: string) {
  if (!mongoose.isObjectIdOrHexString(attemptId)) throw new ApiError("Invalid attempt ID", 400);
  const attempt = await ensureResult(attemptId, userId);
  if (!attempt) throw new ApiError("Finished attempt not found", 404);
  if (!attempt.result) throw new ApiError("Detailed review is unavailable for this older attempt.", 409);
  const snapshot = await TestAttempt.findOne({ _id: attemptId, userId }).select("+review").lean();
  return { ...snapshot.result, submittedAt: snapshot.submittedAt, timeTaken: snapshot.timeTaken,
    status: snapshot.status, review: snapshot.review };
}
