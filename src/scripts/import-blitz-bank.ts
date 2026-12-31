import "dotenv/config";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import mongoose from "mongoose";
import { z } from "zod";
import Course from "../models/course.model.js";
import BlitzQuestion from "../models/blitz-question.model.js";
import { blitzRules } from "../services/blitz-game.service.js";

const item = z.strictObject({
  subject: z.string().trim().min(1).max(100),
  topicId: z.string().trim().min(1).max(100).optional(),
  prompt: z.string().trim().min(1).max(500),
  options: z.array(z.string().trim().min(1).max(200)).length(4),
  correctOption: z.number().int().min(0).max(3),
  explanation: z.string().trim().min(1).max(1000),
  difficulty: z.enum(["easy", "medium", "hard"]),
  provenance: z.string().trim().min(1).max(500),
});

async function run() {
  const { values } = parseArgs({ options: {
    course: { type: "string" }, file: { type: "string" },
    "reviewed-by": { type: "string" }, enable: { type: "boolean" },
  } });
  const reviewer = values["reviewed-by"]?.trim();
  if (!mongoose.isObjectIdOrHexString(values.course) || !values.file || (values.enable && !reviewer)) {
    throw new Error("Supply --course <id> --file <json>. Add --reviewed-by <name> after content review and --enable to offer matches.");
  }
  const items = z.array(item).min(1).max(1000).parse(JSON.parse(await readFile(values.file, "utf8")));
  const seen = new Set<string>();
  const rows = items.map(question => {
    const fingerprint = createHash("sha256").update(question.prompt.normalize("NFKC").toLowerCase().replace(/\s+/g, " ")).digest("hex");
    if (seen.has(fingerprint) || new Set(question.options.map(o => o.toLowerCase())).size !== 4) {
      throw new Error("Duplicate prompt or option in import file");
    }
    seen.add(fingerprint);
    return { ...question, fingerprint };
  });
  if (!process.env.MONGO_URI) throw new Error("Configure MONGO_URI first");
  await mongoose.connect(process.env.MONGO_URI);
  await BlitzQuestion.createIndexes();
  await mongoose.connection.transaction(async session => {
    const course = await Course.findById(values.course).session(session);
    if (!course) throw new Error("Course not found");
    for (const row of rows) {
      const existing = await BlitzQuestion.findOne({ courseId: course._id, fingerprint: row.fingerprint })
        .select("+correctOption").session(session);
      const question = existing ?? new BlitzQuestion({ courseId: course._id });
      question.set(row);
      if (existing && !reviewer && existing.status !== "draft") {
        throw new Error("Editing a previously reviewed question requires --reviewed-by");
      }
      if (reviewer) question.set({ reviewedBy: reviewer, status: "verified" });
      if (existing && !question.isModified()) continue;
      if (reviewer) question.reviewedAt = new Date();
      if (existing) question.version++;
      await question.save({ session });
    }
    if (values.enable) {
      const available = await BlitzQuestion.countDocuments({ courseId: course._id, status: "verified" }).session(session);
      if (available < blitzRules.questionCount) throw new Error("Enable requires ten verified questions");
      course.set("blitz", { enabled: true });
      await course.save({ session });
    }
  });
  console.log(`Processed ${rows.length} Blitz questions for course ${values.course}.`);
}

run().catch(error => {
  console.error(error instanceof Error ? error.message : "Blitz import failed");
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
