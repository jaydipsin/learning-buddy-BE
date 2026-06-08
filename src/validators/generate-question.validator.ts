import z from "zod";
import { ta } from "zod/locales";

// Shared common fields across all payload variants
const basePayloadSchema = z.object({
  examTarget: z.string().min(1, "Target exam is required"),
  difficulty: z.enum(["easy", "medium", "hard"]),
  pyqYear: z.number().int().min(2000).max(2026).optional(), // Dynamic up to current year
});

// // Use a discriminated union based on 'generationMode'
// export const generateQuestionValidator = z.discriminatedUnion(
//   "generationMode",
//   [
//     // Variant A: When doing a full mock test, remove subject and topic completely
//     basePayloadSchema.extend({
//       generationMode: z.literal("FULL_MOCK"),
//     }),

//     // Variant B: When practicing specific topics, subject/topic are strictly REQUIRED
//     basePayloadSchema.extend({
//       generationMode: z.literal("TOPIC_PRACTICE"),
//       subject: z.string().min(1, "Subject is required for topic practice"),
//       topic: z.string().min(1, "Topic is required for topic practice"),
//     }),
//   ],
// );

// export type QuestionGenerationPayload = z.infer<
//   typeof generateQuestionValidator
// >;
