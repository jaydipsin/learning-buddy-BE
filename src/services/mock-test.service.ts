import mongoose from "mongoose";
import questionsModel from "../models/questions.model.js";
import { ApiError } from "../utils/ApiError.js";
import Course from "../models/course.model.js";
import TestAttempt from "../models/test-attempt.model.js";
import {
  IGenerateMockTestPayload,
  IGenerateMockTestResponse,
  IMockTestGenerationJobPayload,
  IMockTestGenerationJobResponse,
  MockTestGenerationJobStatus,
} from "../types/mock-test.interface.js";
import { MockTest, MockTestTimer } from "../models/mock-test.model.js";
import MockTestGenerationJob from "../models/mock-test-generation-job.model.js";
import type { IQuestion } from "../types/questions.interface.js";

export const generateMockTest = async ({
  courseId,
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
  let questionCount = course.questionCount; // Default for 'full' test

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

  if (pyqYears?.length) {
    matchQuery.pyqYear = {
      $in: pyqYears,
    };
    console.log("matchQuery: ", matchQuery.pyqYear);
    console.log("matchQuery: ", matchQuery.pyqYear = {
      $in: pyqYears,
    });
  }

  // Start the test attempt session for the specific user
  const isInProgressTest = await TestAttempt.aggregate([
    {
      $match: {
        status: "in-progress",
        userId: new mongoose.Types.ObjectId(userId),
      },
    },
  ]);

  if (isInProgressTest.length) {
    throw new ApiError(
      "You have an ongoing test attempt. Please complete or cancel it before starting a new one.",
      400,
    );
  }

  await onProgress?.(25, "selecting-questions");

  // Fetch random questions based on the filters For Now
  // FUTURE: Need to extract question based on student performance
  const perYear = Math.floor(questionCount / (pyqYears?.length || 1));
  const remainder = questionCount % (pyqYears?.length || 1);
  let selectedQuestionIds = [];

  let promises: Promise<any[]>[] = [];
  if (pyqYears?.length) {
    promises = pyqYears.map(async (year, index) => {
      const size = perYear + (index < remainder ? 1 : 0);
      const questions = await questionsModel.aggregate([
        {
          $match: {
            ...matchQuery,
            pyqYear: year,
            _id: { $nin: selectedQuestionIds },
          },
        },
        {
          $sample: {
            size,
          },
        },
      ]);

      const newId = questions.map((q) => q._id);
      selectedQuestionIds = [...selectedQuestionIds, ...newId];
      
      return questions;
    });
  } else {
    const fetchQuestions = async () => {
      const questions = await questionsModel.aggregate([
        {
          $match: matchQuery,
        },
        {
          $sample: {
            size: questionCount,
          },
        },
      ]);
      return questions;
    };
    promises.push(fetchQuestions());
  }

  const results = await Promise.all(promises);

  const questions = results.flat().map((q) => q._id);

  if (!questions.length) {
    throw new ApiError("No questions found for the selected filters", 404);
  }

  await onProgress?.(75, "saving-mock-test");

  // create the mock test
  const mockTest = new MockTest({
    isPublic: isPublic,
    course: new mongoose.Types.ObjectId(courseId),
    totalMarks: course.totalMarks,
    questions: questions.map((qId) => ({
      questionId: qId,
      marks: 4,
      negativeMarks: 1,
    })),
    sourceType,
    createdBy: new mongoose.Types.ObjectId(userId),
    presetMeta: {
      pyqYears,
      subjects: subject ? (Array.isArray(subject) ? subject : [subject]) : [],
      topics: topic ? [topic] : [],
      difficulty,
      questionCount: questions.length,
    },
    description: `Mock test for course ${course.name} with ${questions.length} questions.`,
    title: `Mock Test - ${course.name} - ${new Date().toLocaleDateString()}`,
    duration: course.testDuration,
    specialInstructions: `This is a mock test for the course ${course.name}. Please attempt all questions to the best of your ability. Good luck!`,
  });

  await mockTest.save();

  const testAttempt = new TestAttempt({
    userId: new mongoose.Types.ObjectId(userId),
    course: new mongoose.Types.ObjectId(courseId),
    testId: mockTest._id,
    questions: questions,
    startedAt: new Date(),
    status: "in-progress",
  });

  await testAttempt.save();

  const expirationDate = new Date(Date.now() + mockTest.duration * 1000);

  // Save it to the TTL collection
  const mockTestTimer = await MockTestTimer.create({
    attemptId: testAttempt._id,
    expiresAt: expirationDate,
  });

  await onProgress?.(95, "creating-test-attempt");

  return {
    success: true,
    data: questions,
    count: questions.length,
    attemptId: testAttempt._id as mongoose.Types.ObjectId,
    id: mockTest._id as mongoose.Types.ObjectId,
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

  void runMockTestGenerationJob(job._id.toString());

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
  const job = await MockTestGenerationJob.findByIdAndUpdate(
    jobId,
    {
      $set: {
        status: "running",
        progress: 1,
        stage: "starting",
      },
    },
    { new: true },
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

  const deadline = (attempt.startedAt ?? attempt.createdAt).getTime() + test.duration * 1000;
  const remainingSeconds = attempt.status === "in-progress"
    ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
    : 0;

  return {
    attemptId: attempt._id.toString(),
    testId: test._id.toString(),
    title: test.title,
    status: attempt.status === "in-progress" && remainingSeconds === 0 ? "expired" : attempt.status,
    remainingSeconds,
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
  // Fetch the test attempt
  const testAttempt = await TestAttempt.findById(attemptId);
  if (!testAttempt) {
    throw new ApiError("Test attempt not found", 404);
  }

  if (testAttempt.userId.toString() !== userId.toString()) {
    throw new ApiError("You are not authorized to update this test attempt", 403);
  }

  // Check is test inprogress
  if (testAttempt.status !== "in-progress") {
    throw new ApiError("Test attempt is not in progress", 400);
  }

  // Check if the question is part of the test attempt
  if (!testId || !testAttempt.testId.equals(testId)) {
    throw new ApiError("Test ID does not match this attempt", 400);
  }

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
    const parsedIndex = parseInt(normalizedAnswer, 10);
    if (!isNaN(parsedIndex) && question.options[parsedIndex]) {
      selectedIndex = parsedIndex;
      isCorrect = question.options[parsedIndex].isCorrect;
    } else {
      const optIndex = question.options.findIndex(
        (opt) => opt.label.toUpperCase() === normalizedAnswer.toUpperCase(),
      );
      if (optIndex !== -1) {
        selectedIndex = optIndex;
        isCorrect = question.options[optIndex].isCorrect;
      }
    }
  }

  const answerObject = {
    questionId: new mongoose.Types.ObjectId(questionId),
    selectedOptionIndex: selectedIndex,
    isCorrect,
    isSkipped: skipped,
  };

  // Update or insert the answer for this question
  const existingAnswerIndex = testAttempt.answers.findIndex(
    (ans) => ans.questionId.toString() === questionId.toString(),
  );

  if (existingAnswerIndex !== -1) {
    (testAttempt.answers as any)[existingAnswerIndex] = answerObject;
  } else {
    testAttempt.answers.push(answerObject as any);
  }

  await testAttempt.save();

  return answerObject;
};
