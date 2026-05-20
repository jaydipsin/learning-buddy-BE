export type LoginMetadata = {
  ipAddress?: string;
};

// 1. Define the exact exam tracks available in your app
export type ExamTarget =
  | "JEE_MAIN_BTECH" // Paper 1
  | "JEE_MAIN_BARCH" // Paper 2A
  | "JEE_MAIN_BPLAN" // Paper 2B
  | "JEE_ADVANCED"
  | "NEET"
  | "UPSC_PRELIMS";

// 2. Define the modes of generation
export type GenerationMode = "FULL_MOCK" | "TOPIC_PRACTICE";

// 3. The exact payload your frontend will send
export type QuestionGenerationPayload = {
  // --- CORE EXAM CONTEXT (Required) ---
  examTarget: ExamTarget;
  generationMode: GenerationMode;
  difficultyLevel: "easy" | "medium" | "hard";

  // --- TOPIC CONTEXT (Conditional) ---
  // If user clicked "Start Full Mock", frontend leaves these undefined.
  // If user clicked "Practice Physics > Thermodynamics", frontend populates these.
  subject?: string;
  topic?: string;

  // --- PYQ CONTEXT (Optional) ---
  // If the user specifically wants questions modeled after a certain year
  pyqYear?: number;

  // --- STUDENT PERSONALIZATION (Optional but Recommended) ---
  // Replaced Record<string, any> with a strict structure for better LLM prompting
  studentContext?: {
    studentProgress: Record<string, any>;
    weakTopics?: string[]; // Inject this into Groq to generate targeted distractors
    pastMistakeTypes?: "calculation" | "conceptual" | "time_management";
  };
};

export type GeneratedQuestionMistakeCategory =
  | "none"
  | "calculation"
  | "conceptual"
  | "trap";

export type GeneratedQuestionOption = {
  text: string;
  isCorrect: boolean;
  mistakeCategory: GeneratedQuestionMistakeCategory;
  explanation: string;
};

export type GeneratedQuestion = {
  text: string;
  explanation: string;
  subject: string;
  topic?: string | null;
  difficulty: "easy" | "medium" | "hard";
  source: "LLM";
  diagramType: "none" | "image" | "described";
  diagramUrl?: string | null;
  diagramDescription?: string | null;
  options: GeneratedQuestionOption[];
};
