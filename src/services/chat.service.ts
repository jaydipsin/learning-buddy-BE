import { z } from "zod";
import mongoose from "mongoose";
import ChatSession from "../models/chat.model.js";
import Course from "../models/course.model.js";
import TestAttempt from "../models/test-attempt.model.js";
import User from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { courseId } from "../validators/auth.validator.js";
import { buildPrompt, maxMessageLength, needsPerformance, studyFacts, type Turn } from "../helper/prepare-system-prompt.js";
import { profileWindow } from "./study-insights.js";
import { nextMemory, readMemory, writeMemory, type Memory } from "./chat-memory.service.js";

export const chatRequest = z.strictObject({
  message: z.string().trim().min(1, "Enter a question.").max(maxMessageLength, "Keep your question to 800 characters or fewer.")
    .refine(text => Buffer.byteLength(text) <= 1600, "Please shorten your question."),
  courseId: courseId.optional(),
  review: z.strictObject({ attemptId: courseId, number: z.number().int().min(1).max(1000) }).optional(),
});
export type ChatRequest = z.infer<typeof chatRequest>;

export async function chatScope(userId: string, expectedCourse?: string) {
  const user = await User.findById(userId).select("activeCourse course").lean();
  const course = user?.activeCourse;
  if (!course || !user.course?.some(id => String(id) === String(course))) {
    throw new ApiError("Choose an enrolled course before chatting.", 403);
  }
  if (expectedCourse && String(course) !== expectedCourse) {
    throw new ApiError("Your active course changed. Reload the page to continue.", 409);
  }
  return { userId, course, isActive: true, expiresAt: { $gt: new Date() } };
}

type Scope = Awaited<ReturnType<typeof chatScope>>;

export async function recentChat(scope: Scope, count = 6): Promise<Turn[]> {
  const session = await ChatSession.findOne(scope).sort({ updatedAt: -1 })
    .select({ messages: { $slice: -count } }).lean();
  return (session?.messages ?? []).map(({ role, content }) => ({ role, content }));
}

export async function saveExchange(scope: Scope, question: string, reply: string, memory: Memory) {
  const messages = [{ role: "user", content: question }, { role: "assistant", content: reply }];
  return mongoose.connection.transaction(async session => {
    const saved = await writeMemory(scope, memory, session);
    await ChatSession.updateOne(scope, {
      $set: { expiresAt: new Date(Date.now() + 3600_000) },
      $push: { messages: { $each: messages, $slice: -6 } },
    }, { upsert: true, session });
    return saved;
  });
}

async function reviewContext(scope: Scope, review: ChatRequest["review"]) {
  if (!review) return;
  const result = await TestAttempt.findOne({
    _id: review.attemptId, userId: scope.userId, "result.courseId": String(scope.course),
    status: { $in: ["completed", "expired"] },
  }).select({ review: { $slice: [review.number - 1, 1] } }).lean();
  const item = result?.review?.[0];
  if (!item) throw new ApiError("This question is unavailable for your active course.", 404);
  if (!item.correctLabels?.length) throw new ApiError("The answer key is unavailable for this question.", 422);
  if (item.diagrams?.length && item.diagrams.some(diagram => !diagram.description)) {
    throw new ApiError("This question needs a diagram. Describe the figure in a new question.", 422);
  }
  return {
    prompt: item.prompt, passage: item.passageText,
    figures: item.diagrams?.map(diagram => diagram.description),
    options: item.options.map(option => [option.label, option.text]),
    studentAnswer: item.selected ?? "unanswered", verifiedAnswer: item.correctLabels,
    explanation: item.explanation?.slice(0, 180),
  };
}

export async function chatPrompt(scope: Scope, request: ChatRequest) {
  const [course, attempts, history, review, memory] = await Promise.all([
    Course.findById(scope.course).select("name").lean(),
    needsPerformance(request.message) ? TestAttempt.find({
      userId: scope.userId, "result.courseId": String(scope.course), "result.version": 1,
      status: { $in: ["completed", "expired"] },
    }).sort({ submittedAt: -1, _id: -1 }).limit(profileWindow)
      .select("result.marks result.maximum result.correct result.incorrect result.unanswered result.subjects result.topics").lean() : [],
    recentChat(scope, 2),
    reviewContext(scope, request.review),
    readMemory(scope),
  ]);
  if (!course) throw new ApiError("Your course is unavailable.", 404);
  const facts = studyFacts(course.name, attempts.map(a => a.result));
  const prompt = buildPrompt(request.message, facts, history, review, memory);
  if (!prompt) throw new ApiError("This question is too long for review. Ask about one part instead.", 422);
  return { prompt, nextNote: (answer: string) => nextMemory(memory, request.message, answer, review?.prompt) };
}
