import mongoose from "mongoose";
import ChatSession from "../models/chat.model.js";

export const createAndUpdateChatSessionService = async (
  userId: string,
  message: string,
  course: mongoose.Types.ObjectId,
  response: string,
) => {
  const existingSession = await ChatSession.findOne({ userId, isActive: true });
  const sessionId = existingSession ? existingSession._id : null;

  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now
  if (sessionId) {
    // Update existing session
    console.log("Existing session updated:", sessionId);
    return await ChatSession.updateOne(
      { userId, _id: sessionId, isActive: true },
      { 
        $push: {
          messages: [
            { role: "user", content: message },
            { role: "assistant", content: response || "" },
          ],
        },
        expiresAt,
      },
    );
  } else {
    // Create new session
    const newSession = new ChatSession({
      userId,
      expiresAt,
      course,
      messages: [
        { role: "user", content: message },
        { role: "assistant", content: response || "" },
      ],
    });
    return await newSession.save();
  }
};

