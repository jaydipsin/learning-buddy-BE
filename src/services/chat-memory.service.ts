import mongoose, { type ClientSession } from "mongoose";
import { z } from "zod";
import ChatMemory from "../models/chat-memory.model.js";
import ChatSession from "../models/chat.model.js";
import { ApiError } from "../utils/ApiError.js";
import { courseId } from "../validators/auth.validator.js";

const fields = z.strictObject({
  language: z.enum(["auto", "English", "Hindi", "Hinglish"]),
  style: z.enum(["auto", "hint", "steps", "quick"]),
  goal: z.string().trim().max(100),
  minutes: z.number().int().min(1).max(1440).nullable(),
  topic: z.string().trim().max(100),
  stickingPoint: z.string().trim().max(160),
  nextStep: z.string().trim().max(180),
});
export const memoryVersion = z.strictObject({ courseId, revision: z.number().int().nonnegative() });
export const editMemory = memoryVersion.extend({ memory: fields });
export type Memory = z.infer<typeof fields> & { revision: number };
type Owner = { userId: string; course: mongoose.Types.ObjectId };

export const emptyMemory: Memory = {
  revision: 0, style: "auto", language: "auto", goal: "", minutes: null,
  topic: "", stickingPoint: "", nextStep: "",
};

const ownerFilter = ({ userId, course }: Owner) => ({ userId, course });

export async function readMemory(owner: Owner): Promise<Memory> {
  const record = await ChatMemory.findOne(ownerFilter(owner)).select("-_id -userId -course -createdAt -updatedAt -__v").lean();
  return record ? { ...emptyMemory, ...record } : { ...emptyMemory };
}

export async function writeMemory(owner: Owner, memory: Memory, session?: ClientSession): Promise<Memory> {
  const { revision, ...values } = memory;
  // A stale stream or another tab must never restore a note that was cleared.
  const updated = await ChatMemory.updateOne({ ...ownerFilter(owner), revision },
    { $set: values, $inc: { revision: 1 } }, { upsert: revision === 0, session, runValidators: true });
  if (!updated.matchedCount && !updated.upsertedCount) {
    throw new ApiError("Your memory changed in another tab. Reload AI Buddy and try again.", 409);
  }
  return { ...memory, revision: revision + 1 };
}

export async function clearMemory(owner: Owner, revision: number) {
  return mongoose.connection.transaction(async session => {
    const memory = await writeMemory(owner, { ...emptyMemory, revision }, session);
    await ChatSession.deleteMany(ownerFilter(owner), { session });
    return memory;
  });
}

export function isFollowUp(message: string) {
  return /^(?:let['’]s\s+)?(?:continue|resume|carry on|go on|next(?: question)?|what(?:'s| is) next|why|how so|explain (?:it|that|this|more)|another|give me (?:a|another) (?:hint|example)|tell me more|where (?:were we|did we stop))\b/i.test(message)
    || /^(?:(?:my answer is|option|i choose)\s+)?[a-d1-4][.)!]?$/i.test(message)
    || /^(?:आगे|जारी|क्यों|अगला)/.test(message);
}

function shortText(text: string, length: number) {
  const clean = text.replace(/[*#_]/g, "").replace(/\s+/g, " ").trim();
  return clean.length <= length ? clean : clean.slice(0, length - 1).trimEnd() + "…";
}

export function preferencesFor(previous: Memory, message: string): Memory {
  const memory = { ...previous };
  if (/\b(?:hints? first|give me hints? before)\b/i.test(message)) memory.style = "hint";
  if (/\b(?:always|prefer|from now on)\b.*\bstep[ -]by[ -]step\b/i.test(message)) memory.style = "steps";
  if (/\b(?:always|prefer|from now on)\b.*\b(?:short|quick|brief) (?:answers?|replies)\b/i.test(message)) memory.style = "quick";
  const language = message.match(/\b(?:always|prefer|from now on)\b.*\b(english|hindi|hinglish)\b/i)?.[1];
  if (language) memory.language = (language[0].toUpperCase() + language.slice(1).toLowerCase()) as Memory["language"];
  return memory;
}

// Extract a small, editable checkpoint from the successful turn. No extra model call.
export function nextMemory(previous: Memory, message: string, answer: string, reviewTopic?: string): Memory {
  const memory = preferencesFor(previous, message);
  if (/^(?:hi|hello|hey|thanks|thank you|ok|okay|great|cool|yes|no)[!. ]*$/i.test(message)) return memory;
  if (/^(?:please\s+)?(?:give me\s+)?hints? first[.! ]*$/i.test(message)) return memory;
  const lines = answer.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const last = lines.at(-1) || "";
  const point = message.match(/(?:confused (?:by|about)|struggle with|stuck on|don['’]t understand|can['’]t understand)\s+([^.!?\n]+)/i)?.[1]
    ?? message.match(/(?:^|but\s+)([^,.!?\n]+?)\s+confuses me\b/i)?.[1];
  const topic = reviewTopic || point || (/^quiz me on one topic from my course/i.test(message)
    ? lines[0] : message.replace(/^(?:please\s+)?(?:explain|teach me|quiz me on|what (?:is|are)|how (?:do|does)|tell me about)\s+/i, ""));
  if (reviewTopic || !isFollowUp(message)) {
    memory.topic = shortText(topic.split(/[.!?\n]/)[0], 100);
    memory.stickingPoint = point ? shortText(point, 160) : "";
  }
  if (memory.topic) {
    const question = lines.find(line => line.endsWith("?"));
    memory.nextStep = shortText(question || last, 180);
  }
  return memory;
}
