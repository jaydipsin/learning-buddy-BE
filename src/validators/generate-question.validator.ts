import z from "zod";

// Shared common fields across all payload variants
const basePayloadSchema = z.object({
  examTarget: z.enum([
    "JEE_MAIN_BTECH",
    "JEE_MAIN_BARCH",
    "JEE_MAIN_BPLAN",
    "JEE_ADVANCED",
    "NEET",
    "UPSC_PRELIMS",
  ]),
  difficultyLevel: z.enum(["easy", "medium", "hard"]),
  pyqYear: z.number().int().min(2000).max(2026).optional(), // Dynamic up to current year
  studentContext: z
    .object({
      studentProgress: z.record(z.string(), z.any()),
      weakTopics: z.array(z.string()).optional(),
      pastMistakeTypes: z
        .enum(["calculation", "conceptual", "time_management"])
        .optional(),
    })
    .optional(),
});

// Use a discriminated union based on 'generationMode'
export const generateQuestionValidator = z.discriminatedUnion(
  "generationMode",
  [
    // Variant A: When doing a full mock test, subject/topic are omitted
    basePayloadSchema.extend({
      generationMode: z.literal("FULL_MOCK"),
      subject: z.undefined().optional(),
      topic: z.undefined().optional(),
    }),

    // Variant B: When practicing specific topics, subject/topic are strictly REQUIRED
    basePayloadSchema.extend({
      generationMode: z.literal("TOPIC_PRACTICE"),
      subject: z.string().min(1, "Subject is required for topic practice"),
      topic: z.string().min(1, "Topic is required for topic practice"),
    }),
  ],
);

export type QuestionGenerationPayload = z.infer<
  typeof generateQuestionValidator
>;
