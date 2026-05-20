import { getUserDataById } from "../helper/data-retrive.js";
import { getQuestionGenerationPrompt } from "../helper/prepare-system-prompt.js";
import Subject from "../models/subject.model.js";
import {
  GeneratedQuestion,
  QuestionGenerationPayload,
} from "../types/global.types.js";
import { ApiError } from "../utils/ApiError.js";
import { Groq } from "groq-sdk/client.js";
const groq = new Groq();

const EXAM_BLUEPRINTS: Record<
  string,
  { subjects: { name: string; count: number }[] }
> = {
  JEE_MAIN_BTECH: {
    subjects: [
      { name: "Physics", count: 30 },
      { name: "Chemistry", count: 30 },
      { name: "Mathematics", count: 30 },
    ],
  },
  NEET_UG: {
    subjects: [
      { name: "Physics", count: 50 },
      { name: "Chemistry", count: 50 },
      { name: "Biology", count: 100 },
    ],
  },
};

export const generateQuestionsFromAIService = async (
  body: QuestionGenerationPayload,
  userId: string,
): Promise<GeneratedQuestion[]> => {
  const blueprint = EXAM_BLUEPRINTS[body.examTarget];
  try {
    const BATCH_SIZE = 10;
    const allPromises: Promise<any>[] = [];
    const userData = await getUserDataById(userId);
    if (!userData) {
      throw new ApiError("User not found", 404);
    }
    // Fetch subjects for the user's active course to include in the prompt
    const subjects = await Subject.find(
      { courseId: userData.activeCourse },
      { name: 1, _id: 0 },
    );

    // Fetch the weak topics from the user data
    const weakTopics = userData.progress.map((p) => p.weakTopics).flat() || [];

    // Fetch the past mnistake types from the test data if available
    const pastMistakeTypes =
      userData.progress.map((p) => p.pastMistakeTypes).flat() || [];

      for (const subjectInfo of blueprint.subjects) {
        const systemPrompt = getQuestionGenerationPrompt({
          examTarget: body.examTarget,
          difficultyLevel: body.difficultyLevel,
          subject: subjects.map((s) => s.name).join(", "),
          weakTopics: weakTopics,
          pastMistakeType: pastMistakeTypes[0] || null, // Just take the first mistake type for simplicity
        });
        const questionsFromLLM: any = await groq.chat.completions.create({
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: "Generate questions based on the above context.",
            },
          ],
          model: process.env.QUESTION_ANSWERING_MODEL || "gpt-4o",
          temperature: 0.2, // Keep it low for logical/mathematical accuracy
          max_tokens: 1024,
          response_format: { type: "json_object" },
        });
        const rawContent = questionsFromLLM.choices[0]?.message?.content || "";
        let parsedQuestion: GeneratedQuestion;
      }


    try {
      parsedQuestion = JSON.parse(rawContent) as GeneratedQuestion;
    } catch (parseError) {
      throw new ApiError("AI response was not valid JSON", 502);
    }

    if (!parsedQuestion?.text || !Array.isArray(parsedQuestion.options)) {
      throw new ApiError("AI response did not match the expected schema", 502);
    }

    return [parsedQuestion];
  } catch (error) {
    throw new ApiError(
      error.message || "Failed to generate questions",
      error.statusCode || 500,
    );
  }
};
