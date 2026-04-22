import { NextFunction, Request, Response } from "express";
import { getUserDataById } from "../helper/data-retrive.js";
import { ApiError } from "../utils/ApiError.js";
import { Groq } from "groq-sdk/client.js";
import {
  generateIntentDataFromMessage,
  generateSystemPrompt,
} from "../helper/prepare-system-prompt.js";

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
  const { message } = req.body;

  const usertData = await getUserDataById(userId);
  if (!usertData) {
    return next(new ApiError("User not found", 404));
  }
  const intentData = generateIntentDataFromMessage(
    message,
    usertData.course?.subjects.map((s) => s.name),
  );

  const userProgress = usertData.progress || {};

  // Chat with AI Mentor implementation

  const chatCompletion: any = await groq.chat.completions.create({
    messages: [
      {
        role: "user",
        content: generateSystemPrompt(usertData, intentData, userProgress),
      },
    ],
    model: process.env.CHAT_MODEL || "gpt-4o",

    temperature: 0.7,
    max_tokens: 1000,
    top_p: 0.9,
  });
  console.log(
    "Prompt ====== >:",
    generateSystemPrompt(usertData, intentData, userProgress),
  );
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
