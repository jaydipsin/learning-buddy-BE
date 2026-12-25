import mongoose from "mongoose";
import dotenv from "dotenv";
import { rebuildAllInventories, rebuildCourseInventory } from "../services/question-inventory.service.js";

dotenv.config();
const [courseId, ...extra] = process.argv.slice(2);
if (extra.length || (courseId && !mongoose.isObjectIdOrHexString(courseId))) {
  console.error("Usage: npm run inventory:rebuild -- [courseId]");
  process.exitCode = 1;
} else if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is required");
  process.exitCode = 1;
} else {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    if (courseId) {
      const data = await rebuildCourseInventory(courseId);
      console.log(`${data.courseName}: ${data.availableQuestions} available / ${data.totalQuestions} total`);
    } else {
      await rebuildAllInventories();
      console.log("Rebuilt question inventory for all courses");
    }
  } catch (error) {
    console.error("Inventory rebuild failed", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
