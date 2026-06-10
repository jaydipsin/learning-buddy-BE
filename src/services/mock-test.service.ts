import mongoose from "mongoose";
import questionsModel from "../models/questions.model.js";
import { ApiError } from "../utils/ApiError.js";
import Course from "../models/course.model.js";
import TestAttempt from "../models/test-attempt.model.js";

export interface IGenerateMockTestPayload {
  courseId: string;
  subject?: string;
  topic?: string;
  pyqYears?: number[];
  difficulty?: string;
}

export const generateMockTest = async ({
  courseId,
  subject,
  topic,
  pyqYears,
  difficulty,
}: IGenerateMockTestPayload) => {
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
    matchQuery.subject = subject;
  }

  if (topic) {
    matchQuery.topic = topic;
  }

  if (difficulty) {
    matchQuery.difficulty = difficulty;
  }

  if (pyqYears?.length) {
    matchQuery.pyqYear = {
      $in: pyqYears,
    };
  }
  // Fetch random questions based on the filters For Now
  // FUTURE: Need to extract question based on student performance
  const perYear = Math.floor(questionCount / (pyqYears?.length || 1));
  const remainder = questionCount % (pyqYears?.length || 1);
  let promises: Promise<any[]>[] = [];
  if (pyqYears?.length) {
    promises = pyqYears.map((year, index) => {
      const size = perYear + (index < remainder ? 1 : 0);
      return questionsModel.aggregate([
        {
          $match: {
            ...matchQuery,
            pyqYear: year,
          },
        },
        {
          $sample: {
            size,
          },
        },
      ]);
    });
  }

  const results = await Promise.all(promises);

  const questions = results.flat();

  if (!questions.length) {
    throw new ApiError("No questions found for the selected filters", 404);
  }

  // Start the test attempt session
  let testAttempt = null;
  const isInProgressTest = await TestAttempt.aggregate([
    {
      $match: {
        status: "in_progress",
      },
    },
  ]);

  if (isInProgressTest.length) {
    throw new ApiError(
      "You have an ongoing test attempt. Please complete or cancel it before starting a new one.",
      400,
    );
  }
  testAttempt = new TestAttempt({
    course: courseId,
    questions: questions.map((q) => q._id),
    startedAt: new Date(),
  });

  await testAttempt.save();

  return questions;
};
