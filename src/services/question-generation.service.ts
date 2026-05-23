import { getUserDataById } from "../helper/data-retrive.js";
import { getBatchQuestionGenerationPrompt } from "../helper/prepare-system-prompt.js";
import {
  GeneratedQuestion,
  QuestionGenerationPayload,
} from "../types/global.types.js";
import { ApiError } from "../utils/ApiError.js";
import { Groq } from "groq-sdk/client.js";
import { z } from "zod";

const groq = new Groq();

const optionSchema = z.object({
  text: z.string(),
  isCorrect: z.boolean(),
  mistakeCategory: z.string(),
  explanation: z.string(),
});

const questionSchema = z.object({
  text: z.string(),
  explanation: z.string(),
  subject: z.string(),
  topic: z.string().nullable(),
  difficulty: z.string(),
  source: z.string(),
  diagramType: z.string(),
  diagramUrl: z.string().nullable(),
  diagramDescription: z.string().nullable(),
  options: z.array(optionSchema).length(4),
});

const responseSchema = z.object({
  questions: z.array(questionSchema),
});

export const EXAM_BLUEPRINTS: Record<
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

export const generateQuestionsForSubjectService = async (
  subjectName: string,
  questionCount: number,
  body: QuestionGenerationPayload,
  userId: string,
  handleChunk: (questions:GeneratedQuestion[]) => void, 
): Promise<GeneratedQuestion[]> => {
  try {
    const userData = await getUserDataById(userId);
    if (!userData) {
      throw new ApiError("User not found", 404);
    }
    
    const weakTopics = userData.progress.map((p) => p.weakTopics).flat() || [];
    const pastMistakeTypes =
      userData.progress.map((p) => p.pastMistakeTypes).flat() || [];
      
    console.log(`Generating ${questionCount} questions for ${subjectName}...`);
    
    // Chunking Logic
    const CHUNK_SIZE = 5;
    const chunks: number[] = [];
    let remaining = questionCount;
    while (remaining > 0) {
      chunks.push(Math.min(remaining, CHUNK_SIZE));
      remaining -= CHUNK_SIZE;
    }

    const allSubjectQuestions: GeneratedQuestion[] = [];

    // SEQUENTIAL generation for chunks to avoid rate limits
    for (const chunkCount of chunks) {
      const systemPrompt = getBatchQuestionGenerationPrompt({
        examTarget: body.examTarget,
        difficultyLevel: body.difficultyLevel,
        subject: subjectName,
        questionCount: chunkCount,
        weakTopics: weakTopics,
        pastMistakeType: pastMistakeTypes[0] || null, 
      });

      let attempts = 0;
      const maxAttempts = 2;
      let chunkSuccess = false;

      while (attempts < maxAttempts && !chunkSuccess) {
        try {
          attempts++;
          const questionsFromLLM: any = await groq.chat.completions.create({
            messages: [
              { role: "system", content: systemPrompt },
              {
                role: "user",
                content: "Generate questions based on the above context. Ensure strict JSON format without markdown wrappers.",
              },
            ],
            model: process.env.QUESTION_ANSWERING_MODEL || "llama-3.3-70b-versatile",
            temperature: 0.3,
            max_tokens: 4096,
            response_format: { type: "json_object" },
          });
          
          const rawString = questionsFromLLM.choices[0].message.content;
          const cleanString = rawString.replace(/```json/gi, "").replace(/```/g, "").trim();
          const parsedData = JSON.parse(cleanString);
          const validatedData = responseSchema.parse(parsedData);
          
          allSubjectQuestions.push(...(validatedData.questions as GeneratedQuestion[]));
          if(handleChunk) {
            handleChunk(validatedData.questions as GeneratedQuestion[]);
          }
          chunkSuccess = true;
        } catch (error: any) {
          console.error(`Attempt ${attempts} failed for ${subjectName} (Chunk of ${chunkCount}):`, error.message);
          if (attempts >= maxAttempts) {
            throw new Error(`Failed to generate valid questions for ${subjectName} after ${maxAttempts} attempts. Error: ${error.message}`);
          }
        }
      }
    }



    
    return allSubjectQuestions;
  } catch (error: any) {
    console.error(`Error generating questions for ${subjectName}:`, error);
    throw new ApiError(
      error.message || `Failed to generate questions for ${subjectName}`,
      error.statusCode || 500,
    );
  }
};


export const getQuestionChunks = () => {

} 
