import mongoose from "mongoose";
import dotenv from "dotenv";
import bcrypt from "bcrypt";

import Course from "../models/course.model.js";
import Subject from "../models/subject.model.js";
import Question from "../models/questions.model.js";
import User from "../models/user.model.js";
import { MockTest } from "../models/mock-test.model.js";
import TestAttempt from "../models/test-attempt.model.js";

dotenv.config();

const MONGO_URI = process.env.MONGO_DB_SRV_URI;

const DEMO_COURSE_NAME = "Dashboard Demo - NEET PG";
const DEMO_USER_NAME = "dashboard_demo_user";
const DEMO_EMAIL = "dashboard-demo-user@example.com";
const DEMO_PASSWORD = "Dashboard@123";
const DEMO_TEST_TITLE = "Dashboard Demo Mock Test";

type SubjectSeed = {
  key: string;
  name: string;
};

type QuestionSeed = {
  subjectKey: string;
  topic: string;
  text: string;
  explanation: string;
  correctAnswerIndex: number;
};

const subjectSeeds: SubjectSeed[] = [
  { key: "anatomy", name: "Anatomy" },
  { key: "physiology", name: "Physiology" },
  { key: "biochemistry", name: "Biochemistry" },
];

const questionSeeds: QuestionSeed[] = [
  {
    subjectKey: "anatomy",
    topic: "Upper limb",
    text: "Which muscle is the primary flexor of the elbow joint?",
    explanation: "The biceps brachii is the major flexor of the elbow, especially when the forearm is supinated.",
    correctAnswerIndex: 0,
  },
  {
    subjectKey: "anatomy",
    topic: "Thorax",
    text: "Which structure directly separates the thoracic and abdominal cavities?",
    explanation: "The diaphragm forms the muscular partition between the thoracic and abdominal cavities.",
    correctAnswerIndex: 1,
  },
  {
    subjectKey: "anatomy",
    topic: "Neuroanatomy",
    text: "Which cranial nerve is responsible for lateral eye movement?",
    explanation: "The abducens nerve (CN VI) innervates the lateral rectus muscle and abducts the eye.",
    correctAnswerIndex: 2,
  },
  {
    subjectKey: "physiology",
    topic: "Cardiovascular physiology",
    text: "What happens to heart rate during a baroreceptor reflex response to hypotension?",
    explanation: "Reduced arterial pressure lowers baroreceptor firing and increases sympathetic outflow, raising heart rate.",
    correctAnswerIndex: 3,
  },
  {
    subjectKey: "physiology",
    topic: "Respiratory physiology",
    text: "Which gas primarily drives the central chemoreceptor response to ventilation?",
    explanation: "Central chemoreceptors respond mainly to changes in CO2 via the resulting change in CSF pH.",
    correctAnswerIndex: 1,
  },
  {
    subjectKey: "physiology",
    topic: "Renal physiology",
    text: "Which segment of the nephron is the major site of sodium reabsorption?",
    explanation: "The proximal convoluted tubule reabsorbs the largest fraction of filtered sodium.",
    correctAnswerIndex: 0,
  },
  {
    subjectKey: "biochemistry",
    topic: "Enzymes",
    text: "Which class of enzyme catalyzes the transfer of functional groups?",
    explanation: "Transferases move functional groups from one molecule to another.",
    correctAnswerIndex: 2,
  },
  {
    subjectKey: "biochemistry",
    topic: "Metabolism",
    text: "Which coenzyme is derived from niacin (vitamin B3)?",
    explanation: "Niacin is the precursor for NAD and NADP.",
    correctAnswerIndex: 0,
  },
  {
    subjectKey: "biochemistry",
    topic: "Genetics",
    text: "Which base is unique to RNA?",
    explanation: "Uracil replaces thymine in RNA.",
    correctAnswerIndex: 1,
  },
];

const optionBlueprint = [
  "Option A",
  "Option B",
  "Option C",
  "Option D",
];

async function seedDashboardDemoData() {
  if (!MONGO_URI) {
    throw new Error("MONGO_DB_SRV_URI is not set in the environment.");
  }

  await mongoose.connect(MONGO_URI);

  const course = await Course.findOneAndUpdate(
    { name: DEMO_COURSE_NAME },
    {
      name: DEMO_COURSE_NAME,
      questionCount: questionSeeds.length,
      totalMarks: questionSeeds.length * 4,
      testDuration: 5400,
    },
    { upsert: true, new: true },
  );

  const hashedPassword = await bcrypt.hash(DEMO_PASSWORD, 10);

  const user = await User.findOneAndUpdate(
    { email: DEMO_EMAIL },
    {
      $set: {
        userName: DEMO_USER_NAME,
        email: DEMO_EMAIL,
        password: hashedPassword,
        isUserVerified: true,
        role: "student",
        course: [course._id],
        activeCourse: course._id,
        streak: 7,
        airRank: 1823,
        isPremium: false,
      },
      $unset: {
        googleId: 1,
      },
    },
    { upsert: true, new: true },
  );

  await Promise.all([
    TestAttempt.deleteMany({ userId: user._id }),
    MockTest.deleteMany({ createdBy: user._id }),
    Subject.deleteMany({ courseId: course._id }),
    Question.deleteMany({ course: course._id }),
  ]);

  const subjectMap = new Map<string, mongoose.Types.ObjectId>();

  for (const subjectSeed of subjectSeeds) {
    const subject = await Subject.create({
      name: subjectSeed.name,
      courseId: course._id,
    });

    subjectMap.set(subjectSeed.key, subject._id);
  }

  const questions = [] as Array<{
    _id: mongoose.Types.ObjectId;
    subjectKey: string;
  }>;

  for (const [index, questionSeed] of questionSeeds.entries()) {
    const correctIndex = questionSeed.correctAnswerIndex;

    const question = await Question.create({
      course: course._id,
      subject: subjectSeedName(questionSeed.subjectKey),
      topic: questionSeed.topic,
      type: "single_correct",
      text: questionSeed.text,
      explanation: questionSeed.explanation,
      options: optionBlueprint.map((label, optionIndex) => ({
        label: String.fromCharCode(65 + optionIndex),
        text: `${label} for question ${index + 1}`,
        isCorrect: optionIndex === correctIndex,
      })),
      correctMarks: 4,
      negativeMarks: 1,
      difficulty: index % 3 === 0 ? "easy" : index % 3 === 1 ? "medium" : "hard",
      sourceType: "PYQ",
      createdBy: user._id,
      isVerified: true,
    });

    questions.push({ _id: question._id, subjectKey: questionSeed.subjectKey });
  }

  const mockTestQuestions = questions.map((question) => ({
    questionId: question._id,
    marks: 4,
    negativeMarks: 1,
  }));

  const mockTest = await MockTest.create({
    title: DEMO_TEST_TITLE,
    description: "Demo mock test data for dashboard API testing.",
    course: course._id,
    duration: 5400,
    totalMarks: questionSeeds.length * 4,
    questions: mockTestQuestions,
    sourceType: "ADMIN_CREATED",
    isPublic: true,
    createdBy: user._id,
    presetMeta: {
      pyqYears: [2023, 2024],
      subjects: subjectSeeds.map((subject) => subject.name),
      topics: questionSeeds.map((question) => question.topic),
      difficulty: "medium",
      questionCount: questionSeeds.length,
    },
    specialInstructions: "Seeded demo data for learning-buddy dashboard verification.",
  });

  const answersForScore = (correctCount: number, skippedCount: number) =>
    questions.map((question, index) => {
      const isSkipped = index >= correctCount + (questionSeeds.length - correctCount - skippedCount);
      const isCorrect = !isSkipped && index < correctCount;

      return {
        questionId: question._id,
        selectedOptionIndex: isSkipped ? undefined : isCorrect ? questionSeeds[index].correctAnswerIndex : (questionSeeds[index].correctAnswerIndex + 1) % 4,
        isCorrect: isSkipped ? null : isCorrect,
        isSkipped,
      };
    });

  const createAttempt = async (params: {
    score: number;
    timeTaken: number;
    correct: number;
    wrong: number;
    skipped: number;
  }) => {
    await TestAttempt.create({
      userId: user._id,
      testId: mockTest._id,
      questions: questions.map((question) => question._id),
      answers: answersForScore(params.correct, params.skipped),
      subjectWisePerformance: subjectSeeds.map((subjectSeed, subjectIndex) => ({
        subject: subjectMap.get(subjectSeed.key),
        score: [78, 66, 84][subjectIndex],
        timeTaken: [760, 690, 810][subjectIndex],
        totalNumberOfQuestions: 3,
        attempted: 3,
        correct: [2, 2, 3][subjectIndex],
        incorrect: [1, 1, 0][subjectIndex],
        skipped: [0, 0, 0][subjectIndex],
      })),
      score: params.score,
      status: "completed",
      timeTaken: params.timeTaken,
      startedAt: new Date(Date.now() - params.timeTaken * 1000 - 1000),
      submittedAt: new Date(),
    });
  };

  await createAttempt({ score: 61, timeTaken: 3180, correct: 4, wrong: 4, skipped: 1 });
  await createAttempt({ score: 73, timeTaken: 2920, correct: 6, wrong: 2, skipped: 1 });
  await createAttempt({ score: 84, timeTaken: 2710, correct: 7, wrong: 1, skipped: 1 });

  console.log("Seeded dashboard demo data:");
  console.log({
    courseId: course._id.toString(),
    userId: user._id.toString(),
    mockTestId: mockTest._id.toString(),
    loginEmail: DEMO_EMAIL,
    loginPassword: DEMO_PASSWORD,
    questionsSeeded: questions.length,
    attemptsSeeded: 3,
  });
}

function subjectSeedName(subjectKey: string) {
  const subject = subjectSeeds.find((entry) => entry.key === subjectKey);

  if (!subject) {
    throw new Error(`Unknown subject key: ${subjectKey}`);
  }

  return subject.name;
}

seedDashboardDemoData()
  .catch((error) => {
    console.error("Failed to seed dashboard demo data:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });