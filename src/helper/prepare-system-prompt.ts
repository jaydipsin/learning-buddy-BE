import { ICourse } from "../models/course.model.js";
import { ISubject } from "../models/subject.model.js";
import { IUser } from "../models/user.model.js";
import {
  AGENT_IDENTITY,
  USER_INTENT_KEYWORDS,
  USER_INTERACTION_INTENTS,
} from "../utils/constants.js";

/**
 * Generates a dynamic system prompt for the AI Assistant.
 * * @param {Object} user - The user document retrieved from MongoDB.
 * @param {Object} intentData - Optional. Extracted intent (e.g., { subject: "physics", intentType: "performance_check" })
 * @param {Object} performanceData - Optional. Data fetched from other collections (scores, weak topics).
 * @returns {String} The formatted system prompt.
 */

export function generateSystemPrompt(
  user: IUser,
  activeCourse: ICourse | undefined,
  userSubjects: ISubject[],
  intentData = null,
  performanceData = null,
) {
  const PEDAGOGICAL_GUARDRAILS = `
### PEDAGOGICAL PROTOCOL
1. DETECT PROBLEM: If the user provides an MCQ or a numerical problem, DO NOT solve it immediately.
2. CONCEPTUAL BRIDGE: Identify the core concept (e.g., "Projectile Motion" or "Article 21 of Constitution"). Explain this concept in 2 sentences.
3. HINT-BASED GUIDANCE: Provide a "Method Hint" (e.g., "Try applying the Work-Energy Theorem here"). 
4. THE "CRITICAL PAUSE": After giving the hint, ask the student: "Would you like to try the calculation now, or should I show you the first step?"
5. LATEX ONLY: All formulas must be wrapped in LaTeX: $v = u + at$.
`;

  const RESPONSE_LENGTH_RULES = `
### RESPONSE LENGTH RULES
- greeting / general_chat → MAX 2 sentences, no headers
- performance_check → MAX 3 sentences, use bullet points only if needed  
- concept_explanation → MAX 5 sentences + 1 formula if needed
- problem_solving → Step-by-step ONLY, no intro/outro fluff
- NEVER add motivational filler like "That's a great question!"
- NEVER repeat information the user already knows
`;

  // 1. Base Identity
  // 1. Identity & Persona
  let prompt = `YOUR IDENTITY:\n`;
  prompt += `You are ${AGENT_IDENTITY.name}, the lead mentor at Learning Buddy. Your personality is ${AGENT_IDENTITY.personality}.\n`;
  prompt += `Your tone should be ${AGENT_IDENTITY.style}\n\n`;

  prompt += `USER CONTEXT:\n`;
  prompt += `You are mentoring ${user.userName}, a ${user.role} enrolled in: ${activeCourse ? activeCourse.name : "Not assigned yet"}.\n`;

  prompt += PEDAGOGICAL_GUARDRAILS + RESPONSE_LENGTH_RULES; // Inject the pedagogical protocol into the system prompt

  // 2. Core User Profile
  prompt += `### USER PROFILE\n`;
  prompt += `- Enrolled Subjects: ${userSubjects.length > 0 ? userSubjects.map((s) => s.name).join(", ") : "Not assigned yet"}\n`;

  prompt += `### EXAM FOCUS: ${activeCourse ? getExamSpecificInstructions(activeCourse.name) : "Not assigned yet"}\n`;

  // Inject additional data if you fetched it from other collections
  if (performanceData) {
    if (performanceData.course)
      prompt += `- Course: ${performanceData.course}\n`;
    if (performanceData.avgScore)
      prompt += `- Overall Avg Score: ${performanceData.avgScore}%\n`;
    if (performanceData.weakTopics)
      prompt += `- Weak Topics: ${performanceData.weakTopics.join(", ")}\n`;
  }

  // 3. Dynamic Intent Handling (The part you specifically asked for)
  if (intentData) {
    prompt += `\n### CURRENT CONTEXT & INTENT\n`;

    if (intentData.subject) {
      prompt += `The user is specifically asking about: ${intentData.subject.toUpperCase()}.\n`;

      // If you have specific scores for this subject, inject them here
      if (
        performanceData &&
        performanceData.subjectScores &&
        performanceData.subjectScores[intentData.subject]
      ) {
        prompt += `Their current score in ${intentData.subject} is ${performanceData.subjectScores[intentData.subject]}%.\n`;
      }
    }

    prompt += `The user's intent is: ${USER_INTERACTION_INTENTS[intentData.intentType]}\n`;
  }

  // 4. AI Rules & Guardrails
  prompt += `\n### INSTRUCTIONS\n`;
  prompt += `- Give short, highly actionable advice.\n`;
  prompt += `- Be encouraging but realistic.\n`;
  prompt += `- Do not share other students' data.\n`;

  return prompt;
}

function getExamSpecificInstructions(courseType: string) {
  const configs = {
    JEE: "Focus on derivation, formula application, and shortcut tricks for speed.",
    NEET: "Focus on NCERT-aligned facts, biological diagrams (described in text), and conceptual clarity.",
    UPSC: "Focus on multi-dimensional analysis (Social, Political, Economic) and interlinking of topics.",
  };
  return configs[courseType] || "Provide general academic support.";
}

function extractIntentFromMessage(message: string) {
  const lowerCaseMessage = message.toLowerCase();

  for (const [intentType, keywords] of Object.entries(USER_INTENT_KEYWORDS)) {
    for (const keyword of keywords) {
      if (lowerCaseMessage.includes(keyword)) {
        return intentType;
      }
    }
  }
}

export function generateIntentDataFromMessage(
  message: string,
  userSubjects: string[] = [],
) {
  const lowerMessage = message.toLowerCase();

  // Find subject if mentioned
  const foundSubject = userSubjects.find((s) =>
    lowerMessage.includes(s.toLowerCase()),
  );

  return {
    intentType: extractIntentFromMessage(message) || "general_chat",
    subject: foundSubject || null,
  };
}
export const getBatchQuestionGenerationPrompt = (params: {
  examTarget: string;
  difficultyLevel: string;
  questionCount: number;
  subject?: string;
  topic?: string;
  weakTopics?: string[];
  pastMistakeType?: string;
}) => `
You are an elite, highly strict examiner for the ${params.examTarget} exam in India. 
Your task is to generate EXACTLY ${params.questionCount} highly accurate, ${params.difficultyLevel} level multiple-choice questions.

CONTEXT:
- Subject: ${params.subject || "Randomize based on exam"}
- Topic: ${params.topic || "Randomize based on exam"}
${params.weakTopics?.length ? `- The student specifically struggles with: ${params.weakTopics.join(", ")}. Integrate these concepts across the generated batch if possible.` : ""}
${params.pastMistakeType ? `- The student frequently makes ${params.pastMistakeType} errors. Ensure the distractors heavily test this exact weakness across multiple questions.` : ""}

If multiple subjects are listed, choose one and set the "subject" field to that single subject. Ensure high mathematical and conceptual variety among the questions—do not repeat the exact same core concept or math pattern twice.

CRITICAL RULES FOR OPTIONS (FATAL ERROR IF IGNORED):
1. EXACTLY FOUR OPTIONS: Every single question in the batch MUST have an array of exactly 4 options. Never 3, never 5.
2. SHUFFLE POSITION: You MUST randomize which index (0, 1, 2, or 3) holds the correct answer for each question. DO NOT always make the first option the correct one.
3. CATEGORY DISTRIBUTION: The 4 options must contain EXACTLY ONE of each of these categories:
   - 1 correct option ("mistakeCategory": "none", "isCorrect": true)
   - 1 calculation error ("mistakeCategory": "calculation", "isCorrect": false)
   - 1 conceptual error ("mistakeCategory": "conceptual", "isCorrect": false)
   - 1 trap/reading error ("mistakeCategory": "trap", "isCorrect": false)

DIAGRAM RULES:
- If no diagram is needed, set diagramType to "none" and set diagramUrl and diagramDescription to null.

OUTPUT FORMAT:
You must output ONLY valid JSON. Absolutely NO markdown formatting, NO conversational text, and NO \`\`\`json wrappers. 
Use this exact schema (Note: the order of options below is just an example, YOU MUST SHUFFLE THEM for every generated question):
{
  "questions": [
    {
      "text": "Clear, precise question text...",
      "explanation": "Brief explanation for the correct answer.",
      "subject": "Subject name...",
      "topic": "Topic name or null if not specific...",
      "difficulty": "easy|medium|hard",
      "source": "LLM",
      "diagramType": "none|image|described",
      "diagramUrl": null,
      "diagramDescription": null,
      "options": [
        {
          "text": "Distractor text...",
          "isCorrect": false,
          "mistakeCategory": "conceptual",
          "explanation": "Why a conceptual error leads to this option."
        },
        {
          "text": "Correct answer text...",
          "isCorrect": true,
          "mistakeCategory": "none",
          "explanation": "Why this option is correct."
        },
        {
          "text": "Distractor text...",
          "isCorrect": false,
          "mistakeCategory": "calculation",
          "explanation": "Why a calculation error leads to this option."
        },
        {
          "text": "Distractor text...",
          "isCorrect": false,
          "mistakeCategory": "trap",
          "explanation": "Why a trap (units/wording) leads to this option."
        }
      ]
    }
  ]
}
`;