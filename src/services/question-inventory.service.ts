import { randomInt } from "node:crypto";
import { statSync } from "node:fs";
import { join } from "node:path";
import mongoose from "mongoose";
import { pyqMediaDirectory } from "../config/pyq-media.js";
import Course from "../models/course.model.js";
import Question from "../models/questions.model.js";
import QuestionInventory from "../models/question-inventory.model.js";
import User from "../models/user.model.js";
import TestAttempt from "../models/test-attempt.model.js";
import { MockTest } from "../models/mock-test.model.js";
import type { MockTestMode } from "../types/mock-test.interface.js";
import { ApiError } from "../utils/ApiError.js";
import { e1PaperHash, matchesE1 } from "./historical-rank.js";

export const CORRECT_MARKS = 4;
export const NEGATIVE_MARKS = 1;
const E1_COUNT = 180;
const E1_DURATION = 10800;
const MAX_PRACTICE_COUNT = 180;
const DIFFICULTIES = ["easy", "medium", "hard"] as const;
const hash = /^[a-f\d]{64}$/i;
const diagramPattern = /^\/media\/pyq\/([a-z0-9_-]+\/q\d+-asset-\d+-[a-f0-9]{10}\.png)$/i;
const nonempty = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const validYear = (year: number) => Number.isInteger(year) && year >= 1900 && year <= 2100;
const validNumber = (value: string) => /^\d+$/.test(value ?? "") && Number(value) > 0 && Number.isSafeInteger(Number(value));

export interface InventoryQuestion {
  _id: mongoose.Types.ObjectId;
  importId?: string;
  updatedAt?: Date;
  subject?: string;
  topic?: string;
  pyqYear?: number;
  sourcePdf?: string;
  sourcePage?: string;
  sourceQuestionNumber?: string;
  sourceType?: string;
  isVerified?: boolean;
  type?: string;
  text?: string;
  passageText?: string;
  matchLists?: unknown;
  explanation?: string;
  options?: { label: string; text: string; isCorrect: boolean }[];
  subQuestions?: unknown;
  hasDiagram?: boolean;
  diagramRef?: string;
  diagramDescription?: string;
  diagrams?: { ref: string; description?: string; page?: number }[];
  correctMarks?: number;
  negativeMarks?: number;
  difficulty?: string;
  normalization?: {
    paperHash?: string;
    contentHash?: string;
    bookletCode?: string | null;
    expectedQuestions?: number;
    withdrawalReason?: string;
    reviewed?: boolean;
    answerSource?: { kind?: string; evidence?: string };
  };
}

interface CourseMetadata {
  _id: mongoose.Types.ObjectId;
  name: string;
  questionCount: number;
  testDuration: number;
  correctMarks?: number;
  negativeMarks?: number;
}

type Counts = { totalQuestions: number; verifiedQuestions: number; availableQuestions: number };
type Difficulty = typeof DIFFICULTIES[number];
type Paper = Counts & {
  id: string; year: number; bookletCode: string | null; label: string;
  expectedQuestions: number | null; complete: boolean; benchmarkPaper: string | null;
  durationSeconds: number | null; subjects: string[];
  correctMarks?: number; negativeMarks?: number; maximumMarks?: number;
};
export type QuestionConfiguration = Counts & {
  courseId: string; courseName: string; updatedAt: string;
  defaultQuestionCount: number; defaultDurationSeconds: number; maxPracticeQuestions: number;
  correctMarks: number; negativeMarks: number;
  years: (Counts & { year: number })[];
  subjects: (Counts & { name: string; topics: (Counts & { name: string })[] })[];
  difficulties: (Counts & { difficulty: Difficulty })[];
  papers: Paper[];
  recommendation?: { subject: string; reason: string; availableQuestions: number };
  mistakePractice?: { sourceAttemptId: string; availableQuestions: number } | null;
};

export function scoringPolicy(course: Pick<CourseMetadata, "correctMarks" | "negativeMarks">) {
  const correctMarks = course.correctMarks ?? CORRECT_MARKS;
  const negativeMarks = course.negativeMarks ?? NEGATIVE_MARKS;
  if (!Number.isFinite(correctMarks) || correctMarks <= 0 || !Number.isFinite(negativeMarks) || negativeMarks < 0) {
    throw new ApiError("This course has an invalid marking scheme", 422);
  }
  return { correctMarks, negativeMarks };
}

// The existing attempt renderer accepts one option index, including a matching
// combination or a passage question with its own flat set of options.
export function isEligibleQuestion(q: InventoryQuestion, mediaExists: (ref: string) => boolean = publishedDiagramExists, policy = scoringPolicy({})) {
  const n = q.normalization;
  if (q.isVerified !== true || q.sourceType !== "PYQ" || !validYear(q.pyqYear)
    || !nonempty(q.sourcePdf) || !nonempty(q.sourcePage) || !validNumber(q.sourceQuestionNumber)
    || !nonempty(q.importId) || !hash.test(n?.paperHash ?? "") || !hash.test(n?.contentHash ?? "")
    || n.withdrawalReason || !(["answer_key", "printed"].includes(n.answerSource?.kind)
      || (n.answerSource?.kind === "manual" && n.reviewed === true))
    || !nonempty(n.answerSource?.evidence) || !nonempty(q.subject) || !nonempty(q.topic) || !nonempty(q.text)
    || !["single_correct", "match_the_following", "passage_based"].includes(q.type)
    || (q.type === "passage_based" && !nonempty(q.passageText))
    || (q.subQuestions != null && (!Array.isArray(q.subQuestions) || q.subQuestions.length > 0))
    || q.correctMarks !== policy.correctMarks || q.negativeMarks !== policy.negativeMarks) return false;

  const options = q.options;
  if (!Array.isArray(options) || options.length !== 4
    || !options.every(o => o && /^[A-D]$/.test(o.label) && nonempty(o.text) && typeof o.isCorrect === "boolean")
    || new Set(options.map(o => o.label)).size !== 4
    || new Set(options.map(o => o.text.trim())).size !== 4
    || options.filter(o => o.isCorrect).length !== 1) return false;

  if (q.diagrams != null && !Array.isArray(q.diagrams)) return false;
  const refs = [...(q.diagrams ?? []).map(d => d?.ref), ...(q.diagramRef ? [q.diagramRef] : [])];
  return (!q.hasDiagram || refs.length > 0) && refs.every(ref => typeof ref === "string"
    && diagramPattern.test(ref) && mediaExists(ref));
}

function publishedDiagramExists(ref: string) {
  const match = diagramPattern.exec(ref);
  if (!match) return false;
  try { return statSync(join(pyqMediaDirectory, match[1])).isFile(); }
  catch { return false; }
}

function canonicalSubject(subject: string, courseName: string) {
  const name = subject.trim();
  if (!/^neet\b/i.test(courseName)) return name;
  const known = { physics: "Physics", chemistry: "Chemistry", biology: "Biology", botany: "Biology", zoology: "Biology", mathematics: "Mathematics" };
  const key = name.toLowerCase();
  return Object.hasOwn(known, key) ? known[key] : name;
}

// Duplicate imports should never inflate counts or supply duplicate test items.
// Keep the newest record (including a withdrawal); on equal timestamps prefer
// the unverified record to avoid resurrecting a conflicting verification.
export function distinctQuestions(records: InventoryQuestion[]) {
  const distinct = new Map<string, InventoryQuestion>();
  for (const q of records) {
    const key = nonempty(q.importId) ? `import:${q.importId}` : `record:${q._id}`;
    const current = distinct.get(key);
    const time = q.updatedAt instanceof Date ? q.updatedAt.getTime() : 0;
    const previous = current?.updatedAt instanceof Date ? current.updatedAt.getTime() : 0;
    if (!current || time > previous || (time === previous && (
      (current.isVerified === true && q.isVerified !== true) ||
      (current.isVerified === q.isVerified && String(q._id) > String(current._id))
    ))) distinct.set(key, q);
  }
  return [...distinct.values()];
}

function classify(course: CourseMetadata, records: InventoryQuestion[], mediaExists = publishedDiagramExists) {
  const distinct = distinctQuestions(records);
  const cache = new Map<string, boolean>();
  const policy = scoringPolicy(course);
  const available = new Set(distinct.filter(q => isEligibleQuestion(q, ref => {
    if (!cache.has(ref)) cache.set(ref, mediaExists(ref));
    return cache.get(ref);
  }, policy)).map(q => String(q._id)));
  return { distinct, available };
}

function practiceDefaults(course: CourseMetadata) {
  if (!Number.isSafeInteger(course.questionCount) || course.questionCount < 1
      || !Number.isSafeInteger(course.testDuration) || course.testDuration < 1) {
    throw new ApiError("This course has an invalid test duration or question count", 422);
  }
  return { defaultQuestionCount: course.questionCount, defaultDurationSeconds: course.testDuration,
    maxPracticeQuestions: Math.min(MAX_PRACTICE_COUNT, course.questionCount) };
}

function isE1(q: InventoryQuestion) {
  return q.pyqYear === 2020 && q.normalization?.paperHash === e1PaperHash && q.normalization?.bookletCode === "E1";
}

function completeE1(records: InventoryQuestion[], available: Set<string>) {
  const paper = records.filter(q => isE1(q) && available.has(String(q._id)));
  return hasCompleteCoverage(paper, available, E1_COUNT)
    && paper.every(q => q.options.every((option, index) => option.label === "ABCD"[index]))
    && matchesE1(paper.map(q => ({ ...q, options: q.options }))) ? paper : null;
}

function fullE1Paper(records: InventoryQuestion[], mediaExists = publishedDiagramExists) {
  const available = new Set(records.filter(q => isE1(q) && isEligibleQuestion(q, mediaExists, scoringPolicy({}))).map(q => String(q._id)));
  return { paper: completeE1(records, available), available };
}

function hasCompleteCoverage(records: InventoryQuestion[], available: Set<string>, expected: number | null) {
  const eligible = records.filter(q => available.has(String(q._id)));
  return expected !== null && eligible.length === expected
    && eligible.every(q => Number(q.sourceQuestionNumber) <= expected)
    && new Set(eligible.map(q => Number(q.sourceQuestionNumber))).size === expected;
}

function count(records: InventoryQuestion[], available: Set<string>): Counts {
  return {
    totalQuestions: records.length,
    verifiedQuestions: records.filter(q => q.isVerified === true).length,
    availableQuestions: records.filter(q => available.has(String(q._id))).length,
  };
}

function group<K>(records: InventoryQuestion[], key: (q: InventoryQuestion) => K | null) {
  const groups = new Map<K, InventoryQuestion[]>();
  for (const q of records) {
    const k = key(q);
    if (k === null) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(q);
  }
  return groups;
}

export function buildConfiguration(course: CourseMetadata, records: InventoryQuestion[], updatedAt = new Date(), mediaExists = publishedDiagramExists): QuestionConfiguration {
  const { distinct, available } = classify(course, records, mediaExists);
  const counts = (items: InventoryQuestion[]) => count(items, available);
  const yearGroups = group(distinct, q => validYear(q.pyqYear) ? q.pyqYear : null);
  const subjectGroups = group(distinct, q => nonempty(q.subject) ? canonicalSubject(q.subject, course.name) : null);
  const paperGroups = group(distinct, q => validYear(q.pyqYear) && nonempty(q.sourcePdf)
    ? JSON.stringify([q.pyqYear, q.normalization?.paperHash || q.sourcePdf, q.normalization?.bookletCode || null]) : null);
  const fullE1 = fullE1Paper(distinct, mediaExists);
  const papers = [...paperGroups].map(([id, items]): Paper => {
    const [year, , bookletCode] = JSON.parse(id) as [number, string, string | null];
    const e1 = items.every(isE1);
    const expectations = [...new Set(items.map(q => q.normalization?.expectedQuestions).filter(n => n != null))];
    const expected = e1 ? E1_COUNT : expectations.length === 1 && Number.isSafeInteger(expectations[0]) && expectations[0] > 0 && expectations[0] <= 1000 ? expectations[0] : null;
    const paperAvailability = e1 ? fullE1.available : available;
    const complete = hasCompleteCoverage(items, paperAvailability, expected);
    const benchmark = complete && e1 && !!fullE1.paper;
    return { id, year, bookletCode, label: `${course.name} ${year}${bookletCode ? ` · ${bookletCode}` : ""}`,
      ...count(items, paperAvailability), expectedQuestions: expected, complete,
      benchmarkPaper: benchmark ? "neet-2020-e1" : null, durationSeconds: benchmark ? E1_DURATION : null,
      ...(benchmark ? { correctMarks: CORRECT_MARKS, negativeMarks: NEGATIVE_MARKS, maximumMarks: E1_COUNT * CORRECT_MARKS } : {}),
      subjects: [...new Set(items.filter(q => nonempty(q.subject)).map(q => canonicalSubject(q.subject, course.name)))].sort() };
  }).sort((a, b) => b.year - a.year || a.id.localeCompare(b.id));

  return {
    courseId: String(course._id), courseName: course.name, updatedAt: updatedAt.toISOString(),
    ...counts(distinct), ...practiceDefaults(course), ...scoringPolicy(course),
    years: [...yearGroups].map(([year, items]) => ({ year, ...counts(items) })).sort((a, b) => b.year - a.year),
    subjects: [...subjectGroups].sort(([a], [b]) => a.localeCompare(b)).map(([name, items]) => ({ name, ...counts(items),
      topics: [...group(items, q => nonempty(q.topic) ? q.topic.trim() : null)].sort(([a], [b]) => a.localeCompare(b))
        .map(([name, questions]) => ({ name, ...counts(questions) })),
    })),
    difficulties: DIFFICULTIES.map(difficulty => ({ difficulty, ...counts(distinct.filter(q => q.difficulty === difficulty)) })),
    papers,
  };
}

export interface PracticeSelection {
  benchmarkPaper?: string;
  mode?: MockTestMode;
  sourceAttemptId?: string;
  subject?: string | string[];
  topic?: string;
  pyqYears?: number[];
  difficulty?: string;
  questionCount?: number;
}

export function resolveMode(selection: PracticeSelection): MockTestMode {
  return selection.mode ?? (selection.benchmarkPaper ? "full" : selection.pyqYears?.length ? "year" : selection.subject ? "subject" : "quick");
}

export function selectQuestions(course: CourseMetadata, records: InventoryQuestion[], selection: PracticeSelection, mediaExists = publishedDiagramExists, missedIds?: Set<string>) {
  const { distinct, available } = classify(course, records, mediaExists);
  const { defaultQuestionCount, defaultDurationSeconds, maxPracticeQuestions } = practiceDefaults(course);
  const years = [...new Set(selection.pyqYears ?? [])];
  const subjects = [...new Set((Array.isArray(selection.subject) ? selection.subject : selection.subject ? [selection.subject] : []).map(subject => canonicalSubject(subject, course.name)))];
  const mode = resolveMode(selection);
  if ((mode === "mistakes") !== !!selection.sourceAttemptId || (mode === "full") !== !!selection.benchmarkPaper) throw new ApiError("Select a valid test format", 400);
  if (mode === "mistakes" && (!missedIds || years.length || subjects.length || selection.topic || selection.difficulty)) throw new ApiError("Mistake practice uses questions from the selected attempt", 400);
  // Requests without an explicit mode predate the preset UI and can combine filters.
  if (selection.mode) {
    if (years.length && (subjects.length || selection.topic)) throw new ApiError("Choose years or subjects for practice", 400);
    if (mode === "quick" && (years.length || subjects.length || selection.topic || selection.difficulty)
      || mode === "year" && !years.length || mode === "subject" && (!subjects.length || years.length)) throw new ApiError("Choose filters matching the selected test format", 400);
  }
  if (selection.difficulty && !DIFFICULTIES.includes(selection.difficulty as Difficulty)) throw new ApiError("Adaptive testing is not available", 422);
  if (selection.benchmarkPaper) {
    if (selection.benchmarkPaper !== "neet-2020-e1" || subjects.length || selection.topic || selection.difficulty
      || years.some(year => year !== 2020) || (selection.questionCount !== undefined && selection.questionCount !== E1_COUNT)) {
      throw new ApiError("A benchmark paper uses its original questions and timing", 400);
    }
    const { paper } = fullE1Paper(distinct, mediaExists);
    if (!paper) throw new ApiError("The verified 2020 E1 full paper is unavailable. Choose a practice set.", 422);
    const selected = paper.sort((a, b) => Number(a.sourceQuestionNumber) - Number(b.sourceQuestionNumber));
    return { questions: selected.map(q => q._id), records: selected, duration: E1_DURATION, years: [2020] };
  }
  const pool = distinct.filter(q => available.has(String(q._id))
    && (!years.length || years.includes(q.pyqYear))
    && (!subjects.length || subjects.includes(canonicalSubject(q.subject, course.name)))
    && (!selection.topic || q.topic.trim() === selection.topic.trim())
    && (!selection.difficulty || q.difficulty === selection.difficulty)
    && (mode !== "mistakes" || missedIds.has(String(q._id))));
  const size = selection.questionCount ?? Math.min(maxPracticeQuestions, pool.length);
  if (!pool.length) throw new ApiError("No eligible questions are available for this test", 422);
  if (!Number.isInteger(size) || size < 1 || size > maxPracticeQuestions) throw new ApiError(`Choose between 1 and ${maxPracticeQuestions} questions`, 422);
  if (size > pool.length) throw new ApiError(`Only ${pool.length} eligible questions are available for these filters. Choose a smaller question count.`, 422);
  // Sample the combined eligible pool without replacement. Uneven years do not
  // silently shorten a test when another selected year has sufficient questions.
  for (let i = 0; i < size; i++) {
    const j = randomInt(i, pool.length);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const selected = pool.slice(0, size);
  return { questions: selected.map(q => q._id), records: selected, duration: Math.ceil(defaultDurationSeconds * size / defaultQuestionCount), years };
}

export async function requireEnrolledCourse(courseId: string, userId: string) {
  if (!mongoose.isObjectIdOrHexString(courseId)) throw new ApiError("Invalid course ID", 400);
  if (!await User.exists({ _id: userId, course: courseId })) throw new ApiError("You are not enrolled in this course", 403);
  const course = await Course.findById(courseId).select("name questionCount testDuration correctMarks negativeMarks").lean();
  if (!course) throw new ApiError("Course not found", 404);
  return course;
}

export async function readCourseQuestions(courseId: mongoose.Types.ObjectId, session?: mongoose.ClientSession): Promise<InventoryQuestion[]> {
  // Use the raw collection because the external scraper writes provenance fields
  // and BSON values directly, outside Mongoose's schema and default setters.
  return await Question.collection.find({ course: courseId }, { session, projection: {
    importId: 1, updatedAt: 1, subject: 1, topic: 1, pyqYear: 1, sourcePdf: 1, sourcePage: 1,
    sourceQuestionNumber: 1, sourceType: 1, isVerified: 1, type: 1, text: 1, passageText: 1, matchLists: 1, options: 1, subQuestions: 1,
    hasDiagram: 1, diagramRef: 1, diagramDescription: 1, diagrams: 1, explanation: 1, correctMarks: 1, negativeMarks: 1, difficulty: 1, normalization: 1,
  } }).toArray() as unknown as InventoryQuestion[];
}

export async function rebuildCourseInventory(courseId: string) {
  // The replica-set transaction provides a consistent question-bank read and
  // serializes concurrent snapshot writes for the same course via write conflicts.
  return mongoose.connection.transaction(async session => {
    const course = await Course.findById(courseId).select("name questionCount testDuration correctMarks negativeMarks").session(session).lean();
    if (!course) throw new ApiError("Course not found", 404);
    const data = buildConfiguration(course, await readCourseQuestions(course._id, session));
    await QuestionInventory.updateOne({ _id: course._id }, { $set: { data,
      unverifiedQuestions: data.totalQuestions - data.verifiedQuestions, updatedAt: new Date(data.updatedAt) } }, { upsert: true, session });
    return data;
  }, { readConcern: { level: "snapshot" } });
}

export async function getMistakeIds(sourceAttemptId: string, userId: string, courseId: string, session: mongoose.ClientSession | null = null) {
  if (!mongoose.isObjectIdOrHexString(sourceAttemptId)) throw new ApiError("Invalid source attempt ID", 400);
  const attempt = await TestAttempt.findOne({ _id: sourceAttemptId, userId, status: { $in: ["completed", "expired"] } }).select("+review").session(session).lean();
  if (!attempt) throw new ApiError("Finished source attempt not found", 404);
  const test = await MockTest.findOne({ _id: attempt.testId, course: courseId }).session(session).lean();
  if (!test) throw new ApiError("The source attempt belongs to another course", 400);
  if (!Array.isArray(attempt.review)) throw new ApiError("Review is unavailable for this attempt", 422);
  return new Set<string>(attempt.review.filter(item => ["incorrect", "unanswered"].includes(item.outcome)).map(item => String(item.id)));
}

export function recommendSubject(configuration: QuestionConfiguration, results: { subjects?: { subject: string; correct: number; incorrect: number }[] }[]) {
  const totals = new Map<string, { correct: number; answered: number }>();
  for (const result of results) for (const subject of result.subjects ?? []) {
    const name = canonicalSubject(subject.subject, configuration.courseName);
    const total = totals.get(name) ?? { correct: 0, answered: 0 };
    total.correct += subject.correct;
    total.answered += subject.correct + subject.incorrect;
    totals.set(name, total);
  }
  const candidates = configuration.subjects.flatMap(subject => {
    const total = totals.get(subject.name);
    return subject.availableQuestions > 0 && total?.answered >= 5 && total.correct < total.answered
      ? [{ subject: subject.name, availableQuestions: subject.availableQuestions, ...total }] : [];
  }).sort((a, b) => a.correct / a.answered - b.correct / b.answered || b.answered - a.answered);
  const candidate = candidates[0];
  if (!candidate) return undefined;
  return { subject: candidate.subject, availableQuestions: candidate.availableQuestions,
    reason: `You answered ${candidate.correct} of ${candidate.answered} recent ${candidate.subject} questions correctly. Practise this subject to improve.` };
}

export async function getQuestionConfiguration(courseId: string, userId: string, sourceAttemptId?: string) {
  const course = await requireEnrolledCourse(courseId, userId);
  // Never return a cached count after a scraper import, withdrawal or downtime.
  const configuration = await rebuildCourseInventory(courseId);
  const recent = await TestAttempt.find({ userId, status: { $in: ["completed", "expired"] }, "result.courseId": courseId })
    .sort({ submittedAt: -1 }).limit(10).select("result.subjects").lean();
  let mistakePractice = null;
  if (sourceAttemptId) {
    const ids = await getMistakeIds(sourceAttemptId, userId, courseId);
    const { available } = classify(course, await readCourseQuestions(course._id));
    mistakePractice = { sourceAttemptId, availableQuestions: [...ids].filter(id => available.has(id)).length };
  }
  return { ...configuration, recommendation: recommendSubject(configuration, recent.map(row => row.result ?? {})), mistakePractice };
}

export async function rebuildAllInventories() {
  const courses = await Course.find().select("_id").lean();
  const failures: unknown[] = [];
  for (const course of courses) {
    try { await rebuildCourseInventory(String(course._id)); }
    catch (error) { failures.push(error); }
  }
  if (failures.length) throw new AggregateError(failures, `Could not rebuild ${failures.length} course inventories`);
}

export function startInventoryReconciliation() {
  let running = false;
  const reconcile = async () => {
    if (running) return;
    running = true;
    try { await rebuildAllInventories(); }
    catch (error) { console.error("Question inventory reconciliation failed", error instanceof Error ? error.message : error); }
    finally { running = false; }
  };
  void reconcile();
  const timer = setInterval(() => void reconcile(), 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
