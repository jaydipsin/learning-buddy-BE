import { MockTest } from "../models/mock-test.model.js";
import TestAttempt from "../models/test-attempt.model.js";

import User from "../models/user.model.js";
import {
  IDashboardData,
  ILastMockTestDetails,
} from "../types/dashboard.interface.js";
import { ApiError } from "../utils/ApiError.js";

export const getDashboardDataService = async (userId: string) => {
  const userData = await User.findById(userId);

  if (!userData) {
    return new ApiError("User not found", 404);
  }

  // Fetch the lastMocktest details
  let dashboardDetails: IDashboardData | null = null;

  // Fetch the lastMocktest details
  let lastMockTest = await MockTest.findOne({ createdBy: userId }).sort({
    createdAt: -1,
  });

  if (!lastMockTest) {
    throw new ApiError("No mock tests found for the user", 404);
  }
  // Mock test attampted by the user
  const lastMockTestAttempts = await TestAttempt.find({
    $and: [{ userId: userId }, { testId: lastMockTest?._id }],
  }).sort({ createdAt: -1 });

  console.log("lastMockTestAttempts", lastMockTestAttempts);
  const lastMockTestAttemptDetails: ILastMockTestDetails | null =
    lastMockTestAttempts.length
      ? {
          date: lastMockTestAttempts[0].submittedAt, //  the most recent attempt is the one we want to analyze
          attemptDetails: {
            attempts: lastMockTestAttempts.length,
            timeTaken: lastMockTestAttempts[0].timeTaken,
            timeLimit: lastMockTest.duration,
          },
          mockRank: 0, // Placeholder, calculate based on the user's score and the scores of other users who took the same mock test
          questionAnalysis: {
            totalQuestions: lastMockTestAttempts[0].answers.length,
            correctAnswers: lastMockTestAttempts[0].answers.filter(
              (ans) => ans.isCorrect,
            ).length,
            wrongAnswers: lastMockTestAttempts[0].answers.filter(
              (ans) => !ans.isCorrect && !ans.isSkipped,
            ).length,
          },
          scoreDetails: {
            score: lastMockTestAttempts[0].score,
            marksObtained:
              (lastMockTestAttempts[0].score / 100) * lastMockTest.totalMarks, // Calculate marks obtained based on the percentage score
            totalMarks: lastMockTest.totalMarks,
            percentile: 0, // Placeholder, calculate based on the user's score and the scores of other users who took the same mock test
          },
          subjectWisePerformance:
            lastMockTestAttempts[0].subjectWisePerformance.map((perf) => ({
              subject: perf.subject.toString(), // Convert ObjectId to string
              score: perf.score,
              marksObtained: (perf.score / 100) * lastMockTest.totalMarks, // Calculate marks obtained based on the percentage score for the subject
              averageTimePerQuestion: perf.timeTaken / perf.attempted, // Calculate average time per question for the subject
              idealTime: perf.totalNumberOfQuestions * 30, // NOTE : This is for the palceholde and the ideal time is as per what ecxam we are giving
              timeTaken: perf.timeTaken,
              percentile: 0, // Placeholder, calculate based on the user's score for the subject and the scores of other users who took the same mock test
              improvementStatus: "same", // Placeholder, compare with the previous mock test performance for the same subject to determine if it's improved, declined, or the same
            })),
        }
      : null;

  // Recent mock tests attempted by the user
  const recentMockTests = await TestAttempt.find({ userId: userId })
    .sort({ createdAt: -1 })
    .limit(5)
    .populate("testId", "title duration totalMarks"); // Populate the test details (title, duration, totalMarks)

  dashboardDetails = {
    lastMockTestDetails: lastMockTestAttemptDetails,
    userName: userData.userName,
    airRank: userData.airRank || 0, // Placeholder, calculate based on the user's overall performance across all topics
    needsImprovementAreas: [], // NOTE : Placeholder, analyze the user's performance across all mock tests to identify weak topics or question types
    recommendations: {
      // NOTE : Placeholder, provide personalized recommendations based on the user's performance and learning goals
      weakTopics: [],
      suggestedResources: [],
      nextSteps: [],
    },
    recentMockTests: recentMockTests.map((attempt) => ({
      _id: attempt._id.toString(),
      date: attempt.submittedAt,
      mockTestType: lastMockTest.sourceType, // Assuming all attempts are for the same mock test, you can modify this if users can attempt different mock tests
      mockTestLabel: lastMockTest.title, // Assuming all attempts are for the same mock test, you can modify this if users can attempt different mock tests
      percentile: 0, // Placeholder, calculate based on the user's score and the scores of other users who took the same mock test
      score: attempt.score,
    })),
    strengthAreas: [], // NOTE : Placeholder, analyze the user's performance across all mock tests to identify strong topics or question types
    whatToDoNext: [], // NOTE : Placeholder, provide personalized next steps based on the user's performance and learning goals
  };

  return dashboardDetails;
};
