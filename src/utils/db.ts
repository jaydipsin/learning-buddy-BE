import dotenv from "dotenv";
import mongoose from "mongoose";
import { initMockTestTimerWorker } from "../workers/timer.worker.js";
import User from "../models/user.model.js";

dotenv.config();

const mongoConnect = (cb: () => void) => {
  mongoose
    .connect(process.env.MONGO_DB_SRV_URI as string)
    .then(async () => {
      await User.syncIndexes().catch((err) => console.error("Error syncing user indexes:", err));
      cb();
      initMockTestTimerWorker();
      console.log("Connected to MongoDB via Mongoose");
    })
    .catch((err) => console.log(err));
};

export { mongoConnect };
