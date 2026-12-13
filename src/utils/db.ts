import dotenv from "dotenv";
import mongoose from "mongoose";
import { initMockTestTimerWorker } from "../workers/timer.worker.js";
import User from "../models/user.model.js";
import { MockTest } from "../models/mock-test.model.js";

dotenv.config();

const mongoConnect = (cb: () => void) => {
  mongoose
    .connect(process.env.MONGO_URI as string)
    .then(async () => {
      await User.syncIndexes().catch((err) =>
        console.error("Error syncing user indexes:", err),
      );
      cb();
      initMockTestTimerWorker();
      console.log("Connected to MongoDB via Mongoose");
      console.log(await MockTest.collection.indexes());
      await MockTest.syncIndexes();

      console.log(await MockTest.collection.indexes());
      await MockTest.createIndexes();
    })
    .catch((err) => console.log(err));
};

export { mongoConnect };
