import { NextFunction, Request, Response } from "express";
import { getUserDataById } from "../helper/data-retrive.js";
import { ApiError } from "../utils/ApiError.js";
import { Groq } from "groq-sdk/client.js";
import {
  generateIntentDataFromMessage,
  generateSystemPrompt,
  getBatchQuestionGenerationPrompt,
} from "../helper/prepare-system-prompt.js";
import ChatSession from "../models/chat.model.js";
import { createAndUpdateChatSessionService } from "../services/chat.service.js";
import Subject from "../models/subject.model.js";
import Course from "../models/course.model.js";
import {
  GeneratedQuestion,
  QuestionGenerationPayload,
} from "../types/global.types.js";
import {
  generateQuestionsForSubjectService,
  EXAM_BLUEPRINTS,
} from "../services/question-generation.service.js";
import {
  createEmptyMockTestService,
  appendQuestionsToMockTestService,
} from "../services/mock-test.service.js";

const groq = new Groq();

export const chatWithAIMentor = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  console.log("Chat with AI Mentor request received:", {
    user: req.user,
    body: req.body,
  });
  const userId = req.user._id;
  const { message } = req.body; // The user's actual question

  const userData = await getUserDataById(userId);
  if (!userData) return next(new ApiError("User not found", 404));

  const activeCourse = await Course.findById(userData.activeCourse);
  if (!activeCourse) return next(new ApiError("Active course not found", 404));

  const userSubjects = await Subject.find({ courseId: activeCourse._id });

  const intentData = generateIntentDataFromMessage(
    message,
    userSubjects.map((s) => s.name),
  );
  const systemPrompt = generateSystemPrompt(
    userData,
    activeCourse,
    userSubjects,
    intentData,
    userData.progress,
  );
  const userProgress = userData.progress || {};

  // Chat with AI Mentor implementation

  const stream: any = await groq.chat.completions.create({
    messages: [
      { role: "system", content: systemPrompt }, // The Identity and Context
      { role: "user", content: message }, // The user's current message
    ],
    model: process.env.CHAT_MODEL || "gpt-4o",
    temperature: 1,
    max_completion_tokens: 1024,
    top_p: 1,
    stream: true,
    stop: null,
  });

  // Chat session start if not already active, else continue the session

  // createAndUpdateChatSessionService(
  //   userId,
  //   message,
  //   userData.activeCourse,
  //   stream.choices[0]?.message?.content || "",
  // );

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  // res.setHeader("Content-Encoding", "none");

  let responseText = "";
  const keepAlive = setInterval(() => {
    res.write(": keep-alive ping\n\n");
  }, 15000);
  for await (const chunk of stream) {
    const text = chunk.choices[0]?.delta?.content || "";
    responseText += text;
    res.write(text);
  }
  console.log("Chat with AI Mentor response received:", {
    user: req.user,
    body: req.body,
    responseText,
  });
  const chatSession = await createAndUpdateChatSessionService(
    userId,
    message,
    userData.activeCourse,
    responseText,
  );
  res.end();
};

export const generateMockTest = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const userId = req.user._id;
  const questionGenerationPayload: QuestionGenerationPayload = req.body;
  const blueprint = EXAM_BLUEPRINTS[questionGenerationPayload.examTarget];

  if (!blueprint) {
    return next(new ApiError("Invalid exam target", 400));
  }

  try {
    // IMP: Setting this for SSE to send as chunk of question generated on frontend
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    // 1. Initialize an empty Mock Test document
    const mockTest = await createEmptyMockTestService(userId);
    let updatedMockTest = mockTest;

    const handleChunk = (questions: GeneratedQuestion[]) => {
      // This function will be called with each chunk of generated questions
      // You can choose to send this chunk immediately to the frontend via SSE
      const chunkData = JSON.stringify(questions);
      res.write(`data: ${chunkData}\n\n`); // Send chunk as SSE
    };

    // 2. Sequentially process subjects to avoid rate limits
    for (const subjectInfo of blueprint.subjects) {
      console.log(`Starting generation for subject: ${subjectInfo.name}`);

      // Generate questions sequentially within the subject
      const subjectQuestions = await generateQuestionsForSubjectService(
        subjectInfo.name,
        subjectInfo.count,
        questionGenerationPayload,
        userId,
        handleChunk, // Pass the chunk handler to receive generated questions in real-time
      );

      // 3. Incrementally append generated questions to the existing Mock Test
      updatedMockTest =
        (await appendQuestionsToMockTestService(
          mockTest._id.toString(),
          subjectQuestions,
        )) || updatedMockTest;
    }
    res.write(`data: ${JSON.stringify({ status: "done" })}\n\n`);
    res.end();
  } catch (error: any) {
    res.write(`data: ${JSON.stringify({ status: "done" })}\n\n`);
    res.end();
    console.error("Failed during sequential mock test generation:", error);
    next(new ApiError(error.message || "Mock test generation failed", 500));
  }
};
