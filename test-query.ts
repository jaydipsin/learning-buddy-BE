import mongoose from "mongoose";
import questionsModel from "./src/models/questions.model.js";
import courseModel from "./src/models/course.model.js";

const MONGO_URI = "mongodb+srv://jaydipsinghchouhan93_db_user:jaydipsinghchouhan93_db_user@cluster0.uliuaoj.mongodb.net/learning-buddy?appName=Cluster0";

async function run() {
  try {
    await mongoose.connect(MONGO_URI);
    console.log("Connected to MongoDB");

    const courses = await courseModel.find({});
    console.log("Courses in DB:", courses.map(c => ({ id: c._id.toString(), name: c.name })));

    const totalQuestions = await questionsModel.countDocuments({});
    console.log("Total Questions in DB:", totalQuestions);

    if (totalQuestions > 0) {
      const sample = await questionsModel.findOne({});
      console.log("Sample Question fields and types:");
      console.log("- course type:", typeof sample?.course, "value:", sample?.course);
      console.log("- subject type:", typeof sample?.subject, "value:", sample?.subject);
      console.log("- pyqYear type:", typeof sample?.pyqYear, "value:", sample?.pyqYear);
      console.log("- difficulty type:", typeof sample?.difficulty, "value:", sample?.difficulty);
      console.log("Sample details:", JSON.stringify(sample, null, 2));

      // Let's test queries
      if (courses.length > 0) {
        const testCourse = courses[0];
        console.log(`\nTesting query with Course ObjectId: ${testCourse._id}`);
        const q1 = await questionsModel.find({ course: testCourse._id });
        console.log(`Query by Course ObjectId count: ${q1.length}`);

        console.log(`\nTesting query with Course string: "${testCourse._id.toString()}"`);
        const q2 = await questionsModel.find({ course: testCourse._id.toString() });
        console.log(`Query by Course string count: ${q2.length}`);

        console.log(`\nTesting query with Course name: "${testCourse.name}"`);
        const q3 = await questionsModel.find({ course: testCourse.name });
        console.log(`Query by Course name count: ${q3.length}`);
      }
    }
  } catch (err) {
    console.error("Error:", err);
  } finally {
    await mongoose.disconnect();
  }
}

run();
