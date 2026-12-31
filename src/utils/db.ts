import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import Otp from "../models/otp.model.js";
import { MockTest } from "../models/mock-test.model.js";
import TestAttempt from "../models/test-attempt.model.js";
import MockTestGenerationJob from "../models/mock-test-generation-job.model.js";
import BlitzQuestion from "../models/blitz-question.model.js";
import BlitzSeat from "../models/blitz-seat.model.js";
import BlitzMatch from "../models/blitz-match.model.js";
import BlitzRequest from "../models/blitz-request.model.js";
import ChatMemory from "../models/chat-memory.model.js";
import ChatSession from "../models/chat.model.js";

dotenv.config();

const mongoConnect = (cb: () => void) => {
  mongoose
    .connect(process.env.MONGO_URI as string)
    .then(async () => {
      // Auth relies on unique email, username, Google identity and OTP indexes.
      await Promise.all([User.createIndexes(), Otp.createIndexes(), MockTest.createIndexes(),
        TestAttempt.createIndexes(), MockTestGenerationJob.createIndexes(), BlitzQuestion.createIndexes(),
        BlitzSeat.createIndexes(), BlitzMatch.createIndexes(), BlitzRequest.createIndexes(),
        ChatMemory.createIndexes(), ChatSession.createIndexes()]);
      cb();
      console.log("Connected to MongoDB via Mongoose");
    })
    .catch(async () => {
      console.error("Database connection or index initialization failed");
      await mongoose.disconnect().catch(() => {});
      process.exitCode = 1;
    });
};

export { mongoConnect };
