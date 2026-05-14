import mongoose from "mongoose";
import ChatSession from "../models/chat.model.js";

export const createAndUpdateChatSessionService = async (
  userId: string,
  message: string,
  course: mongoose.Types.ObjectId,
  response: string,
) => {
  // const existingSession = await ChatSession.findOne({ userId, isActive: true });
  // const sessionId = existingSession ? existingSession._id : null;

  const SESSION_DURATION = 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + SESSION_DURATION);

  const session = await ChatSession.findOneAndUpdate(
    {
      userId,
      course, // Ensure we are chatting within the same course context
      isActive: true
    },
    {
      $push: {
        messages: {
          $each: [
            { role: "user", content: message },
            { role: "assistant", content: response || "" },
          ],
        },
      },
    },
    {
      new: true,
    }
  );
  if (session) {
    return session
  }
  else {
    // Create new session
    const newSession = new ChatSession({
      userId,
      course,
      expiresAt, // Set initial expiration
      messages: [
        { role: "user", content: message },
        { role: "assistant", content: response || "" },
      ],
    });
    return await newSession.save();
  }
};

