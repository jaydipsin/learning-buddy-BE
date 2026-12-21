import mongoose from "mongoose";
import questionsModel from "../models/questions.model.js";
import { ApiError } from "../utils/ApiError.js";
import Course from "../models/course.model.js";
import TestAttempt from "../models/test-attempt.model.js";
import User from "../models/user.model.js";
import {
  IGenerateMockTestPayload,
  IGenerateMockTestResponse,
  IMockTestGenerationJobPayload,
  IMockTestGenerationJobResponse,
  MockTestGenerationJobStatus,
} from "../types/mock-test.interface.js";
import { MockTest } from "../models/mock-test.model.js";
import MockTestGenerationJob from "../models/mock-test-generation-job.model.js";
import type { IQuestion } from "../types/questions.interface.js";

import { e1PaperHash, matchesE1 } from "./historical-rank.js";
import { ensureResult } from "./attempt-result.service.js";

function getAttemptDeadline(attempt: { startedAt?: Date; createdAt: Date }, duration: number) {
  return (attempt.startedAt ?? attempt.createdAt).getTime() + duration * 1000;
}

async function closeAttempt(
  attempt: { _id: mongoose.Types.ObjectId; startedAt?: Date; createdAt: Date },
  userId: string,
  deadline: number,
  session: mongoose.ClientSession | null = null,
) {
  const now = Date.now();
  const submittedAt = Math.min(now, deadline);
  const startedAt = (attempt.startedAt ?? attempt.createdAt).getTime();

  // A conditional update closes the attempt once, even if two tabs submit together.
  const closed = await TestAttempt.findOneAndUpdate(
    { _id: attempt._id, userId, status: "in-progress" },
    {
      $set: {
        coachStatus: "pending",
        status: now >= deadline ? "expired" : "completed",
        submittedAt: new Date(submittedAt),
        timeTaken: Math.max(0, Math.floor((submittedAt - startedAt) / 1000)),
      },
    },
    { returnDocument: "after", session },
  ).select("status submittedAt").lean();
  await ensureResult(String(attempt._id), userId, session, true);
  return closed;
}

export const getActiveAttemptService = async (
  userId: string,
  session: mongoose.ClientSession | null = null,
) => {
  const attempts = await TestAttempt.find({ userId, status: "in-progress" })
    .select("testId startedAt createdAt questions answers")
    .sort({ createdAt: -1 })
    .session(session)
    .lean();
  if (!attempts.length) return null;

  const tests = await MockTest.find({ _id: { $in: attempts.map((attempt) => attempt.testId) } })
    .select("title duration")
    .session(session)
    .lean();
  const testsById = new Map(tests.map((test) => [test._id.toString(), test]));

  for (const attempt of attempts) {
    const test = testsById.get(attempt.testId?.toString());
    if (!test) continue;
    const expiresAt = getAttemptDeadline(attempt, test.duration);
    const serverTime = Date.now();

    // Use the same server deadline for resuming, generating and saving answers.
    // The first request after expiry can close an attempt even while the app was closed.
    if (expiresAt <= serverTime) {
      await closeAttempt(attempt, userId, expiresAt, session);
      continue;
    }

    return {
      attemptId: attempt._id.toString(),
      title: test.title,
      expiresAt,
      serverTime,
      questionCount: attempt.questions.length,
      answeredCount: attempt.answers?.filter((answer) =>
        !answer.isSkipped && Number.isInteger(answer.selectedOptionIndex),
      ).length ?? 0,
    };
  }

  return null;
};

async function requireNoActiveAttempt(userId: string, session?: mongoose.ClientSession) {
  if (await getActiveAttemptService(userId, session)) {
    throw new ApiError("You have an ongoing test. Resume or finish it before generating another.", 409);
  }
}

export const completeAttemptService = async (attemptId: string, userId: string) => {
  if (!mongoose.isObjectIdOrHexString(attemptId)) {
    throw new ApiError("Invalid test attempt ID", 400);
  }

  const ownedAttempt = { _id: attemptId, userId };
  const attempt = await TestAttempt.findOne(ownedAttempt).lean();
  if (!attempt) throw new ApiError("Test attempt not found", 404);

  if (attempt.status !== "in-progress") {
    await ensureResult(attemptId, userId);
    return { attemptId, status: attempt.status, submittedAt: attempt.submittedAt };
  }

  const test = await MockTest.findById(attempt.testId).select("duration").lean();
  if (!test) throw new ApiError("Mock test for this attempt was not found", 404);

  const deadline = getAttemptDeadline(attempt, test.duration);
  // A concurrent request that missed the update reads the original submission time.
  const result = await closeAttempt(attempt, userId, deadline)
    ?? await TestAttempt.findOne(ownedAttempt).select("status submittedAt").lean();
  if (!result) throw new ApiError("Test attempt not found", 404);
  return { attemptId, status: result.status, submittedAt: result.submittedAt };
};

export const generateMockTest = async ({
  courseId,
  benchmarkPaper,
  subject,
  topic,
  pyqYears,
  difficulty,
  isPublic,
  sourceType,
  userId,
}: IGenerateMockTestPayload, onProgress?: (progress: number, stage: string) => Promise<void> | void): Promise<IGenerateMockTestResponse> => {
  await onProgress?.(10, "validating-configuration");
  // Fetch the Course Details
  const course = await Course.findById(courseId);
  if (!course) {
    throw new ApiError("Course not found", 404);
  }

  // Determine the number of questions based on difficulty
  const questionCount = benchmarkPaper ? 180 : course.questionCount;
  const duration = benchmarkPaper ? 10800 : course.testDuration;
  if (!Number.isInteger(questionCount) || questionCount < 1
    || !Number.isFinite(duration) || duration <= 0) {
    throw new ApiError("This course has an invalid test duration or question count", 422);
  }
  const years = benchmarkPaper ? [2020] : [...new Set(pyqYears ?? [])];

  const matchQuery: Record<string, any> = {
    course: new mongoose.Types.ObjectId(courseId),
  };


  if (subject) {
    if (Array.isArray(subject)) {
      matchQuery.subject = { $in: subject };
    } else {
      matchQuery.subject = subject;
    }
  }

  if (topic) {
    matchQuery.topic = topic;
  }

  if (difficulty && difficulty !== "adaptive") {
    matchQuery.difficulty = difficulty;
  }

  await requireNoActiveAttempt(userId);

  await onProgress?.(25, "selecting-questions");

  const sample = (size: number, year?: number) =>
    questionsModel.aggregate<{ _id: mongoose.Types.ObjectId }>([
      { $match: year === undefined ? matchQuery : { ...matchQuery, pyqYear: year } },
      { $sample: { size } },
      { $project: { _id: 1 } },
    ]);
  const perYear = Math.floor(questionCount / (years.length || 1));
  const remainder = questionCount % (years.length || 1);
  // A question has one paper year. Deduplicating years keeps the sample pools disjoint.
  let questions: mongoose.Types.ObjectId[];
  if (benchmarkPaper) {
    const paper = await questionsModel.find({ course: course._id, isVerified: true, sourceType: "PYQ",
      pyqYear: 2020, "normalization.paperHash": e1PaperHash, "normalization.bookletCode": "E1" })
      .select("importId normalization.contentHash sourceQuestionNumber isVerified pyqYear options.isCorrect")
      .lean<(Parameters<typeof matchesE1>[0][number] & { _id: mongoose.Types.ObjectId })[]>();
    if (!matchesE1(paper)) throw new ApiError("The verified 2020 E1 full paper is unavailable. Choose a practice set.", 422);
    questions = paper.sort((a, b) => Number(a.sourceQuestionNumber) - Number(b.sourceQuestionNumber)).map(q => q._id);
  } else {
    const results = years.length
      ? await Promise.all(years.slice(0, questionCount).map((year, index) => sample(perYear + Number(index < remainder), year)))
      : [await sample(questionCount)];
    questions = results.flat().map(q => q._id);
  }

  if (!questions.length) {
    throw new ApiError("No questions found for the selected filters", 404);
  }

  await onProgress?.(75, "saving-mock-test");

  const questionSlots = questions.map((questionId) => ({ questionId, marks: 4, negativeMarks: 1 }));
  await onProgress?.(95, "creating-test-attempt");

  // Both requests write the same user row. MongoDB retries the losing transaction,
  // which then sees the committed attempt. The paper and attempt commit together.
  const { mockTestId, attemptId } = await mongoose.connection.transaction(async (session) => {
    const userUpdate = await User.updateOne(
      { _id: userId },
      { $inc: { mockTestGenerationVersion: 1 } },
      { session, timestamps: false },
    );
    if (!userUpdate.matchedCount) throw new ApiError("User not found", 404);
    await requireNoActiveAttempt(userId, session);

    const mockTest = new MockTest({
      isPublic,
      course: course._id,
      totalMarks: questionSlots.reduce((total, question) => total + question.marks, 0),
      questions: questionSlots,
      sourceType,
      createdBy: userId,
      presetMeta: {
        pyqYears: years,
        subjects: subject ? (Array.isArray(subject) ? subject : [subject]) : [],
        topics: topic ? [topic] : [],
        difficulty,
        questionCount: questions.length,
      },
      description: `Mock test for course ${course.name} with ${questions.length} questions.`,
      title: benchmarkPaper ? "NEET 2020 · E1 full paper" : `Mock Test - ${course.name} - ${new Date().toLocaleDateString()}`,
      duration,
      specialInstructions: `This is a mock test for the course ${course.name}. Please attempt all questions to the best of your ability. Good luck!`,
    });
    await mockTest.save({ session });

    const testAttempt = new TestAttempt({
      userId,
      testId: mockTest._id,
      questions,
      startedAt: new Date(),
      status: "in-progress",
    });
    await testAttempt.save({ session });
    return { mockTestId: mockTest._id, attemptId: testAttempt._id };
  });

  return {
    success: true,
    data: questions,
    count: questions.length,
    attemptId,
    id: mockTestId,
  };
};

export const createMockTestGenerationJob = async (
  payload: IMockTestGenerationJobPayload,
): Promise<IMockTestGenerationJobResponse> => {
  const job = await MockTestGenerationJob.create({
    userId: new mongoose.Types.ObjectId(payload.userId),
    payload,
    status: "queued",
    progress: 0,
    stage: "queued",
  });

  void runMockTestGenerationJob(job._id.toString()).catch((error) => {
    console.error("Unable to update mock test generation job", job._id, error);
  });

  return {
    jobId: job._id,
    status: job.status as MockTestGenerationJobStatus,
    progress: job.progress,
    stage: job.stage,
  };
};

export const getMockTestGenerationJob = async (
  jobId: string,
  userId: string,
): Promise<IMockTestGenerationJobResponse> => {
  if (!mongoose.isObjectIdOrHexString(jobId)) throw new ApiError("Invalid generation job ID", 400);
  const job = await MockTestGenerationJob.findOne({
    _id: jobId,
    userId: new mongoose.Types.ObjectId(userId),
  }).lean();

  if (!job) {
    throw new ApiError("Mock test generation job not found", 404);
  }

  return {
    jobId: job._id,
    status: job.status as MockTestGenerationJobStatus,
    progress: job.progress,
    stage: job.stage,
    questionIds: job.questionIds,
    mockTestId: job.mockTestId,
    attemptId: job.attemptId,
    error: job.error,
  };
};

const runMockTestGenerationJob = async (jobId: string): Promise<void> => {
  const job = await MockTestGenerationJob.findOneAndUpdate(
    { _id: jobId, status: "queued" },
    {
      $set: {
        status: "running",
        progress: 1,
        stage: "starting",
      },
    },
    { returnDocument: "after" },
  );

  if (!job) {
    return;
  }

  try {
    const result = await generateMockTest(
      job.payload as IMockTestGenerationJobPayload,
      async (progress, stage) => {
        await MockTestGenerationJob.findByIdAndUpdate(jobId, {
          $set: { progress, stage },
        });
      },
    );

    await MockTestGenerationJob.findByIdAndUpdate(jobId, {
      $set: {
        status: "completed",
        progress: 100,
        stage: "completed",
        questionIds: result.data,
        mockTestId: result.id,
        attemptId: result.attemptId,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Mock test generation failed";

    await MockTestGenerationJob.findByIdAndUpdate(jobId, {
      $set: {
        status: "failed",
        stage: "failed",
        error: message,
      },
    });
  }
};


type AttemptQuestion = Pick<
  IQuestion,
  "subject" | "text" | "passageText" | "diagramRef" | "diagramDescription"
> & {
  _id: mongoose.Types.ObjectId;
  options: Pick<IQuestion["options"][number], "label" | "text">[];
  diagrams?: { ref: string; description?: string; page?: number }[];
};

export const getAttemptQuestionsService = async (attemptId: string, userId: string) => {
  if (!mongoose.isObjectIdOrHexString(attemptId)) {
    throw new ApiError("Invalid test attempt ID", 400);
  }

  const attempt = await TestAttempt.findOne({ _id: attemptId, userId }).lean();
  if (!attempt) {
    throw new ApiError("Test attempt not found", 404);
  }

  const [test, questionRecords] = await Promise.all([
    MockTest.findById(attempt.testId).select("title duration").lean(),
    questionsModel.find({ _id: { $in: attempt.questions } })
      .select("subject text passageText diagramRef diagramDescription diagrams options.label options.text")
      .lean<AttemptQuestion[]>(),
  ]);
  if (!test) {
    throw new ApiError("Mock test for this attempt was not found", 404);
  }

  const questionsById = new Map(questionRecords.map((question) => [question._id.toString(), question]));
  const questions = attempt.questions.map((questionId) => {
    const id = questionId.toString();
    const question = questionsById.get(id);
    if (!question) {
      throw new ApiError("A question saved for this attempt is no longer available", 409);
    }

    return {
      id,
      subject: question.subject,
      prompt: question.text,
      passageText: question.passageText,
      diagramRef: question.diagramRef,
      diagramDescription: question.diagramDescription,
      diagrams: question.diagrams?.map(({ ref, description, page }) => ({ ref, description, page })),
      options: question.options.map(({ label, text }) => ({ label, text })),
    };
  });

  const deadline = getAttemptDeadline(attempt, test.duration);
  const serverTime = Date.now();
  const currentStatus = attempt.status === "in-progress" && deadline <= serverTime
    ? (await closeAttempt(attempt, userId, deadline)
      ?? await TestAttempt.findOne({ _id: attemptId, userId }).select("status").lean())?.status ?? "expired"
    : attempt.status;
  const remainingSeconds = currentStatus === "in-progress"
    ? Math.max(0, Math.ceil((deadline - serverTime) / 1000))
    : 0;

  return {
    attemptId: attempt._id.toString(),
    testId: test._id.toString(),
    title: test.title,
    status: currentStatus,
    remainingSeconds,
    expiresAt: deadline,
    serverTime,
    questions,
    answers: attempt.answers?.map(({ questionId, selectedOptionIndex, isSkipped }) => ({
      questionId: questionId.toString(),
      selectedOptionIndex,
      isSkipped,
    })) ?? [],
  };
};

export const submitAnswerService = async (
  attemptId: string,
  userId: string,
  testId: string,
  questionId: string,
  answer: string | number,
  skipped: boolean = false,
) => {
  if (!mongoose.isObjectIdOrHexString(attemptId)) {
    throw new ApiError("Invalid test attempt ID", 400);
  }
  const testAttempt = await TestAttempt.findById(attemptId);
  if (!testAttempt) {
    throw new ApiError("Test attempt not found", 404);
  }

  if (testAttempt.userId.toString() !== userId.toString()) {
    throw new ApiError("You are not authorized to update this test attempt", 403);
  }

  // Check is test inprogress
  if (testAttempt.status !== "in-progress") {
    throw new ApiError("This attempt has ended", 409);
  }

  // Check if the question is part of the test attempt
  if (!testId || !testAttempt.testId.equals(testId)) {
    throw new ApiError("Test ID does not match this attempt", 400);
  }

  const test = await MockTest.findById(testAttempt.testId).select("duration").lean();
  if (!test) throw new ApiError("Mock test for this attempt was not found", 404);
  const deadline = getAttemptDeadline(testAttempt, test.duration);

  if (
    !questionId ||
    !testAttempt.questions.some((attemptQuestionId) =>
      attemptQuestionId.toString() === questionId.toString(),
    )
  ) {
    throw new ApiError("Question is not part of this test attempt", 400);
  }

  // Fetch the question details
  const question = await questionsModel.findById(questionId);
  if (!question) {
    throw new ApiError("Question not found", 404);
  }

  // Check if the answer is correct
  let isCorrect: boolean | null = null;
  let selectedIndex: number | undefined = undefined;

  if (!skipped) {
    const normalizedAnswer = String(answer ?? "").trim();
    selectedIndex = /^\d+$/.test(normalizedAnswer)
      ? Number(normalizedAnswer)
      : question.options.findIndex((option) => option.label.toUpperCase() === normalizedAnswer.toUpperCase());
    const chosenOption = question.options[selectedIndex];
    if (!chosenOption) throw new ApiError("Select a valid answer option", 400);
    isCorrect = chosenOption.isCorrect;
  }

  const answerObject = {
    questionId: new mongoose.Types.ObjectId(questionId),
    selectedOptionIndex: selectedIndex,
    isCorrect,
    isSkipped: skipped,
  };

  // Check status and deadline in the same write so a late answer cannot reopen a finished test.
  const update = await TestAttempt.updateOne(
    {
      _id: testAttempt._id,
      userId,
      status: "in-progress",
      $expr: { $lt: ["$$NOW", new Date(deadline)] },
    },
    [{
      $set: {
        answers: {
          $concatArrays: [
            {
              $filter: {
                input: { $ifNull: ["$answers", []] },
                cond: { $ne: ["$$this.questionId", answerObject.questionId] },
              },
            },
            [{ $literal: { ...answerObject, _id: new mongoose.Types.ObjectId() } }],
          ],
        },
      },
    }],
    { updatePipeline: true },
  );
  if (!update.matchedCount) throw new ApiError("This attempt has ended", 409);

  // Keep scoring evidence in MongoDB. The in-progress client only needs a save receipt.
  return { questionId: answerObject.questionId, selectedOptionIndex: selectedIndex, isSkipped: skipped };
};
