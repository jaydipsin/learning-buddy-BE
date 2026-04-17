import { NextFunction, Request, Response } from "express";
import { getUserDataById } from "../helper/data-retrive.js";
import { ApiError } from "../utils/ApiError.js";
import { Groq } from "groq-sdk/client.js";

const groq = new Groq();

export const chatWithAIMentor = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const userId = req.user._id;

  const usertData = await getUserDataById(userId);
  if (!usertData) {
    return next(new ApiError("User not found", 404));
  }
};

const chatCompletion = await groq.chat.completions.create({
  messages: [
    {
      role: "user",
      content: "Your message",
    },
  ],
  model: process.env.CHAT_MODEL || "gpt-4o",

  temperature: 0.7,
  max_tokens: 1000,
  top_p: 0.9,
});
