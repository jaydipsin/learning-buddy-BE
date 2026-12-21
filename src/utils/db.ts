import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import Otp from "../models/otp.model.js";
import { MockTest } from "../models/mock-test.model.js";

dotenv.config();

const mongoConnect = (cb: () => void) => {
  mongoose
    .connect(process.env.MONGO_URI as string)
    .then(async () => {
      // Auth relies on unique email, username, Google identity and OTP indexes.
      await Promise.all([User.createIndexes(), Otp.createIndexes()]);
      await MockTest.syncIndexes();
      await MockTest.createIndexes();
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
