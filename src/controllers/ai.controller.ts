import { NextFunction, Request, Response } from "express";
import { getUserDataById } from "../helper/data-retrive.js";
import { ApiError } from "../utils/ApiError.js";
import { Groq } from "groq-sdk/client.js";
import {
  generateIntentDataFromMessage,
  generateSystemPrompt,
} from "../helper/prepare-system-prompt.js";
import ChatSession from "../models/chat.model.js";
import { createAndUpdateChatSessionService } from "../services/chat.service.js";
import Subject from "../models/subject.model.js";
import Course from "../models/course.model.js";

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

  const chatCompletion: any = await groq.chat.completions.create({
    messages: [
      { role: "system", content: systemPrompt }, // The Identity and Context
      { role: "user", content: message }, // The user's current message
    ],
    model: process.env.CHAT_MODEL || "gpt-4o",
    temperature: 0.7,
    max_tokens: 1000,
    top_p: 0.9,
  });

  // Chat session start if not already active, else continue the session

    createAndUpdateChatSessionService(
    userId,
    message,
    userData.activeCourse,
    chatCompletion.choices[0]?.message?.content || "",
  );

  console.log("Prompt ====== >:", systemPrompt);
  console.log(
    "AI Mentor Response:",
    chatCompletion.choices[0]?.message?.content || "",
  );

  res.status(200).json({
    message: "AI Mentor response generated successfully",
    data: {
      response: chatCompletion.choices[0]?.message?.content || "",
    },
  });
};
