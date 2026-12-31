import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import Question from "../models/questions.model.js";
import TestAttempt from "../models/test-attempt.model.js";
import User from "../models/user.model.js";
import { MockTest } from "../models/mock-test.model.js";
import MockTestGenerationJob from "../models/mock-test-generation-job.model.js";
import { ApiError } from "../utils/ApiError.js";
import type { IGenerateMockTestPayload, IGenerateMockTestResponse, IMockTestGenerationJobPayload, IMockTestGenerationJobResponse, MockTestGenerationJobStatus } from "../types/mock-test.interface.js";
import { ensureResult } from "./attempt-result.service.js";
import { recordStudyDay } from "./streak.service.js";
import { requireNoBlitzActivity } from "./blitz-activity.service.js";
import { getMistakeIds, readCourseQuestions, requireEnrolledCourse, resolveMode, selectQuestions, type InventoryQuestion } from "./question-inventory.service.js";

const outstanding = ["ready", "in-progress"];
type Session = mongoose.ClientSession;
type JobLease = { id: string; token: string };
const terminalJobExpiry = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
export function canonicalJobPayload(payload: IMockTestGenerationJobPayload) {
  return JSON.stringify(Object.fromEntries(Object.entries({ ...payload, userId: String(payload.userId) })
    .filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b))));
}
const jobStatus = (job): IMockTestGenerationJobResponse => ({
  jobId: job._id, status: job.status as MockTestGenerationJobStatus,
  progress: job.progress, stage: job.stage, questionIds: job.questionIds,
  mockTestId: job.mockTestId, attemptId: job.attemptId, error: job.error,
});

function checkId(id: string, name = "test attempt") {
  if (!mongoose.isObjectIdOrHexString(id)) throw new ApiError(`Invalid ${name} ID`, 400);
}

export function getAttemptDeadline(attempt: { expiresAt?: Date; startedAt?: Date; createdAt: Date }, duration: number) {
  return attempt.expiresAt?.getTime() ?? (attempt.startedAt ?? attempt.createdAt).getTime() + duration * 1000;
}

// Closing and grading share a transaction and the same conditional status transition.
// Concurrent completion, timeout and answer requests cannot change a published result.
async function closeAttempt(attempt, userId: string, deadline: number, session: Session) {
  const now = Date.now();
  const submittedAt = Math.min(now, deadline);
  const startedAt = (attempt.startedAt ?? attempt.createdAt).getTime();
  const closed = await TestAttempt.findOneAndUpdate({ _id: attempt._id, userId, status: "in-progress" }, {
    $set: { coachStatus: "pending", status: now >= deadline ? "expired" : "completed",
      submittedAt: new Date(submittedAt), timeTaken: Math.max(0, Math.floor((submittedAt - startedAt) / 1000)) },
  }, { returnDocument: "after", session }).lean();
  await ensureResult(String(attempt._id), userId, session, true);
  if (closed?.status === "completed" && closed.answers?.some(answer => !answer.isSkipped && Number.isInteger(answer.selectedOptionIndex))) {
    await recordStudyDay(userId, submittedAt, session);
  }
  return closed;
}

async function finalize(attemptId: string, userId: string, onlyExpired = false, existingSession?: Session) {
  const run = async (session: Session) => {
    const attempt = await TestAttempt.findOne({ _id: attemptId, userId }).session(session).lean();
    if (!attempt) throw new ApiError("Test attempt not found", 404);
    if (attempt.status === "ready" && !onlyExpired) {
      return await TestAttempt.findOneAndUpdate({ _id: attemptId, userId, status: "ready" },
        { $set: { status: "abandoned", submittedAt: new Date() } }, { returnDocument: "after", session }).lean();
    }
    if (attempt.status !== "in-progress") {
      await ensureResult(attemptId, userId, session);
      return attempt;
    }
    const test = await MockTest.findById(attempt.testId).select("duration").session(session).lean();
    if (!test) throw new ApiError("Mock test for this attempt was not found", 404);
    const deadline = getAttemptDeadline(attempt, test.duration);
    if (onlyExpired && deadline > Date.now()) return attempt;
    return await closeAttempt(attempt, userId, deadline, session) ?? attempt;
  };
  return existingSession ? run(existingSession) : mongoose.connection.transaction(run);
}

export async function completeAttemptService(attemptId: string, userId: string) {
  checkId(attemptId);
  const attempt = await finalize(attemptId, userId);
  return { attemptId, status: attempt.status, submittedAt: attempt.submittedAt };
}

export async function getActiveAttemptService(userId: string, session: Session | null = null) {
  const attempts = await TestAttempt.find({ userId, status: { $in: outstanding } }).sort({ createdAt: -1 }).session(session).lean();
  for (const attempt of attempts) {
    const test = await MockTest.findById(attempt.testId).select("title duration course").session(session).lean();
    if (!test) continue;
    const expiresAt = attempt.status === "ready" ? null : getAttemptDeadline(attempt, test.duration);
    const serverTime = Date.now();
    if (expiresAt !== null && expiresAt <= serverTime) {
      await finalize(String(attempt._id), userId, true, session);
      continue;
    }
    return { attemptId: String(attempt._id), courseId: String(test.course), title: test.title, status: attempt.status,
      expiresAt, serverTime, durationSeconds: test.duration, questionCount: attempt.questions.length,
      answeredCount: attempt.answers?.filter(answer => !answer.isSkipped && Number.isInteger(answer.selectedOptionIndex)).length ?? 0 };
  }
  return null;
}

async function requireNoActiveAttempt(userId: string, session: Session) {
  if (await getActiveAttemptService(userId, session)) throw new ApiError("You already have a prepared or ongoing test. Resume or finish it first.", 409);
}

async function lockEnrolledUser(userId: string, courseId: string, session: Session) {
  const result = await User.updateOne({ _id: userId, course: courseId }, { $inc: { mockTestGenerationVersion: 1 } }, { session, timestamps: false });
  if (!result.matchedCount) throw new ApiError("You are not enrolled in this course", 403);
}

async function selectForPayload(course, payload: IGenerateMockTestPayload, session?: Session) {
  const ids = payload.sourceAttemptId ? await getMistakeIds(payload.sourceAttemptId, payload.userId, String(course._id), session) : undefined;
  return selectQuestions(course, await readCourseQuestions(course._id, session), payload, undefined, ids);
}

export async function generateMockTest(payload: IGenerateMockTestPayload, lease?: JobLease): Promise<IGenerateMockTestResponse> {
  const { userId, subject, topic, difficulty, benchmarkPaper, isPublic, sourceType } = payload;
  const course = await requireEnrolledCourse(payload.courseId, userId);
  return mongoose.connection.transaction(async session => {
    // All job creation and test generation writes for one user serialize here.
    await lockEnrolledUser(userId, String(course._id), session);
    await requireNoBlitzActivity(userId, session);
    await requireNoActiveAttempt(userId, session);
    const { records, questions, duration, years } = await selectForPayload(course, payload, session);
    const mode = resolveMode(payload);
    const labels = { quick: "Quick practice", subject: "Subject practice", year: "Previous-year practice", full: "Full paper", mistakes: "Mistake practice" };
    const slots = records.map(q => ({ questionId: q._id, marks: q.correctMarks, negativeMarks: q.negativeMarks }));
    const mockTest = new MockTest({
      course: course._id, duration, totalMarks: slots.reduce((total, slot) => total + slot.marks, 0),
      questions: slots, questionSnapshot: records, sourceType, isPublic, createdBy: userId,
      title: benchmarkPaper === "neet-2020-e1" ? "NEET 2020 · E1 full paper" : `${course.name} · ${labels[mode]}`,
      presetMeta: { mode, sourceAttemptId: payload.sourceAttemptId, benchmarkPaper, pyqYears: years, subjects: subject ? (Array.isArray(subject) ? subject : [subject]) : [], topics: topic ? [topic] : [], difficulty, questionCount: questions.length },
    });
    await mockTest.save({ session });
    const attempt = new TestAttempt({ userId, testId: mockTest._id, questions, status: "ready" });
    await attempt.save({ session });
    if (lease) {
      // The job outcome and the attempt commit together. A stale worker can never
      // publish an attempt after another worker has claimed its expired lease.
      const updated = await MockTestGenerationJob.updateOne({ _id: lease.id, status: "running", leaseToken: lease.token },
        { $set: { status: "completed", progress: 100, stage: "completed", questionIds: questions, mockTestId: mockTest._id, attemptId: attempt._id, expiresAt: terminalJobExpiry() },
          $unset: { leaseToken: 1, leaseUntil: 1, error: 1 } }, { session });
      if (!updated.matchedCount) throw new ApiError("Generation job was reclaimed", 409);
    }
    return { success: true, data: questions, count: questions.length, attemptId: attempt._id, id: mockTest._id };
  });
}

export async function createMockTestGenerationJob(payload: IMockTestGenerationJobPayload) {
  const { userId, requestId } = payload;
  const course = await requireEnrolledCourse(payload.courseId, userId);
  const job = await mongoose.connection.transaction(async session => {
    await lockEnrolledUser(userId, String(course._id), session);
    if (requestId) {
      const previous = await MockTestGenerationJob.findOne({ userId, requestId }).session(session).lean();
      if (previous) {
        if (canonicalJobPayload(previous.payload) !== canonicalJobPayload(payload)) throw new ApiError("This request ID was already used with a different configuration", 409);
        return previous;
      }
    }
    await requireNoBlitzActivity(userId, session);
    await requireNoActiveAttempt(userId, session);
    if (await MockTestGenerationJob.exists({ userId, status: { $in: ["queued", "running"] } }).session(session)) {
      throw new ApiError("A test is already being prepared. Resume that generation.", 409);
    }
    await selectForPayload(course, payload, session);
    const pending = new MockTestGenerationJob({ userId, requestId, payload, status: "queued", progress: 0, stage: "queued" });
    return await pending.save({ session });
  });
  void runMockTestGenerationJob(String(job._id)).catch(error => console.error("Generation worker failed", error));
  return jobStatus(job);
}

export async function getActiveGenerationJob(userId: string) {
  const job = await MockTestGenerationJob.findOne({ userId, status: { $in: ["queued", "running"] } }).sort({ createdAt: -1 }).lean();
  return job ? jobStatus(job) : null;
}

export async function getMockTestGenerationJob(jobId: string, userId: string) {
  checkId(jobId, "generation job");
  const job = await MockTestGenerationJob.findOne({ _id: jobId, userId }).lean();
  if (!job) throw new ApiError("Mock test generation job not found", 404);
  return jobStatus(job);
}

const leaseMs = 120_000;
const maxRuns = 3;
function claimable(now = new Date()) {
  return { $or: [{ status: "queued" }, { status: "running", $or: [{ leaseUntil: { $lte: now } }, { leaseUntil: null }] }] };
}

export async function runMockTestGenerationJob(jobId: string) {
  const token = randomUUID();
  const job = await MockTestGenerationJob.findOneAndUpdate({ _id: jobId, ...claimable(),
    $and: [{ $or: [{ runCount: { $lt: maxRuns } }, { runCount: { $exists: false } }] }] },
    { $set: { status: "running", progress: 25, stage: "selecting-questions", leaseToken: token, leaseUntil: new Date(Date.now() + leaseMs) }, $inc: { runCount: 1 } },
    { returnDocument: "after" }).lean();
  if (!job) return;
  try {
    await generateMockTest(job.payload, { id: jobId, token });
  } catch (error) {
    // A transient infrastructure failure releases the job to the bounded worker.
    // Invalid configuration or exhausted retries are terminal and visible.
    const terminal = error instanceof ApiError || job.runCount >= maxRuns;
    await MockTestGenerationJob.updateOne({ _id: jobId, status: "running", leaseToken: token }, {
      $set: { status: terminal ? "failed" : "queued", stage: terminal ? "failed" : "queued",
        error: error instanceof ApiError ? error.message : "Unable to prepare the test. Please try again.", ...(terminal ? { expiresAt: terminalJobExpiry() } : {}) },
      $unset: { leaseToken: 1, leaseUntil: 1 },
    });
  }
}

export async function recoverMockTestJobs() {
  // Older queued/running jobs were created with a TTL; keep them until terminal.
  await MockTestGenerationJob.updateMany({ status: { $in: ["queued", "running"] }, expiresAt: { $exists: true } }, { $unset: { expiresAt: 1 } });
  await MockTestGenerationJob.updateMany({ ...claimable(), runCount: { $gte: maxRuns } },
    { $set: { status: "failed", stage: "failed", error: "Test preparation was interrupted. Please try again.", expiresAt: terminalJobExpiry() }, $unset: { leaseToken: 1, leaseUntil: 1 } });
  const pending = await MockTestGenerationJob.find(claimable()).select("_id").sort({ createdAt: 1 }).limit(20).lean();
  for (const job of pending) await runMockTestGenerationJob(String(job._id));
}

type AttemptQuestion = InventoryQuestion;

async function attemptQuestions(test, ids: mongoose.Types.ObjectId[], session?: Session): Promise<AttemptQuestion[]> {
  if (Array.isArray(test.questionSnapshot)) return test.questionSnapshot;
  // Legacy active attempts used the live bank. They still load if their data exists.
  return Question.find({ _id: { $in: ids } }).select("subject text passageText diagramRef diagramDescription diagrams options").session(session ?? null).lean<AttemptQuestion[]>();
}

export function answerReceipt(answer) {
  return { questionId: String(answer.questionId), selectedOptionIndex: answer.selectedOptionIndex ?? null,
    isSkipped: !!answer.isSkipped, markedForReview: !!answer.markedForReview, revision: answer.revision ?? 0 };
}

export async function getAttemptQuestionsService(attemptId: string, userId: string) {
  checkId(attemptId);
  let attempt = await TestAttempt.findOne({ _id: attemptId, userId }).lean();
  if (!attempt) throw new ApiError("Test attempt not found", 404);
  const test = await MockTest.findById(attempt.testId).select("+questionSnapshot").lean();
  if (!test) throw new ApiError("Mock test for this attempt was not found", 404);
  const expiresAt = attempt.status === "ready" || attempt.status === "abandoned" ? null : getAttemptDeadline(attempt, test.duration);
  if (attempt.status === "in-progress" && expiresAt <= Date.now()) attempt = await finalize(attemptId, userId, true);
  const serverTime = Date.now();
  const ready = attempt.status === "ready";
  const records = ready || attempt.status === "abandoned" ? [] : await attemptQuestions(test, attempt.questions);
  const byId = new Map(records.map(question => [String(question._id), question]));
  const questions = ready || attempt.status === "abandoned" ? [] : attempt.questions.map(questionId => {
    const question = byId.get(String(questionId));
    if (!question) throw new ApiError("A question saved for this attempt is no longer available", 409);
    return { id: String(questionId), subject: question.subject, prompt: question.text, passageText: question.passageText,
      diagramRef: question.diagramRef, diagramDescription: question.diagramDescription,
      diagrams: question.diagrams?.map(({ ref, description, page }) => ({ ref, description, page })),
      options: question.options.map(({ label, text }) => ({ label, text })) };
  });
  const uniform = test.questions.every(q => q.marks === test.questions[0]?.marks && q.negativeMarks === test.questions[0]?.negativeMarks);
  return { attemptId, testId: String(test._id), courseId: String(test.course), title: test.title, status: attempt.status,
    durationSeconds: test.duration, questionCount: attempt.questions.length, maximumMarks: test.totalMarks,
    ...(uniform && test.questions.length ? { correctMarks: test.questions[0].marks, negativeMarks: test.questions[0].negativeMarks } : {}),
    remainingSeconds: ready ? test.duration : attempt.status === "in-progress" ? Math.max(0, Math.ceil((expiresAt - serverTime) / 1000)) : 0,
    expiresAt, serverTime, questions, answers: ready ? [] : (attempt.answers ?? []).map(answerReceipt) };
}

export async function startAttemptService(attemptId: string, userId: string) {
  checkId(attemptId);
  const attempt = await TestAttempt.findOne({ _id: attemptId, userId }).lean();
  if (!attempt) throw new ApiError("Test attempt not found", 404);
  if (!outstanding.includes(attempt.status)) throw new ApiError("This attempt has ended", 409);
  const test = await MockTest.findById(attempt.testId).select("duration").lean();
  if (!test) throw new ApiError("Mock test for this attempt was not found", 404);
  await TestAttempt.updateOne({ _id: attemptId, userId, status: "ready" }, [{ $set: {
    status: "in-progress", startedAt: "$$NOW", expiresAt: { $add: ["$$NOW", test.duration * 1000] },
  } }], { updatePipeline: true });
  return getAttemptQuestionsService(attemptId, userId);
}

export function nextAnswerState(previous, desired: { selectedOptionIndex: number | null; markedForReview: boolean }, expectedRevision?: number) {
  const revision = previous?.revision ?? 0;
  const identical = !!previous && (previous.selectedOptionIndex ?? null) === desired.selectedOptionIndex
    && !!previous.isSkipped === (desired.selectedOptionIndex === null) && !!previous.markedForReview === desired.markedForReview;
  if (expectedRevision !== undefined && (expectedRevision > revision || expectedRevision < revision && !identical)) throw new ApiError("This answer has changed. Reload the saved answer before editing again.", 409);
  return { identical, revision: identical ? revision : revision + 1 };
}

export async function submitAnswerService(attemptId: string, userId: string, testId: string, questionId: string,
  answer: string | number | null, skipped = false, markedForReview?: boolean, expectedRevision?: number) {
  checkId(attemptId);
  return mongoose.connection.transaction(async session => {
    const attempt = await TestAttempt.findOne({ _id: attemptId, userId }).session(session).lean();
    if (!attempt) throw new ApiError("Test attempt not found", 404);
    if (attempt.status !== "in-progress") throw new ApiError("This attempt is not running", 409);
    if (String(attempt.testId) !== testId) throw new ApiError("Test ID does not match this attempt", 400);
    if (!attempt.questions.some(id => String(id) === questionId)) throw new ApiError("Question is not part of this test attempt", 400);
    const test = await MockTest.findById(attempt.testId).select("+questionSnapshot").session(session).lean();
    if (!test) throw new ApiError("Mock test for this attempt was not found", 404);
    const deadline = getAttemptDeadline(attempt, test.duration);
    if (deadline <= Date.now()) throw new ApiError("This attempt has ended", 409);
    const question = (await attemptQuestions(test, [new mongoose.Types.ObjectId(questionId)], session)).find(q => String(q._id) === questionId);
    if (!question) throw new ApiError("Question not found", 404);
    let selectedOptionIndex: number | null = null;
    if (!skipped && answer !== null) {
      const normalized = String(answer ?? "").trim();
      selectedOptionIndex = /^\d+$/.test(normalized) ? Number(normalized) : question.options.findIndex(option => option.label.toUpperCase() === normalized.toUpperCase());
      if (!question.options[selectedOptionIndex]) throw new ApiError("Select a valid answer option", 400);
    }
    const previous = attempt.answers.find(item => String(item.questionId) === questionId);
    const desired = { selectedOptionIndex, markedForReview: markedForReview ?? !!previous?.markedForReview };
    const next = nextAnswerState(previous, desired, expectedRevision);
    if (next.identical) return answerReceipt(previous);
    const saved = { questionId: new mongoose.Types.ObjectId(questionId), ...desired, isSkipped: selectedOptionIndex === null,
      isCorrect: selectedOptionIndex === null ? null : question.options[selectedOptionIndex].isCorrect, revision: next.revision };
    const update = await TestAttempt.updateOne({ _id: attemptId, userId, status: "in-progress", $expr: { $lt: ["$$NOW", new Date(deadline)] } },
      { $set: { answers: [...attempt.answers.filter(item => String(item.questionId) !== questionId), saved] } }, { session });
    if (!update.matchedCount) throw new ApiError("This attempt has ended", 409);
    return answerReceipt(saved);
  });
}

export async function expireMockTestAttempts() {
  const due = await TestAttempt.find({ status: "in-progress", $or: [{ expiresAt: { $lte: new Date() } }, { expiresAt: null }] }).select("userId").lean();
  for (const attempt of due) {
    try { await finalize(String(attempt._id), String(attempt.userId), true); }
    catch (error) { console.error("Unable to finalize expired test", String(attempt._id), error); }
  }
}
