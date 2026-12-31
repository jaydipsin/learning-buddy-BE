import Groq from "groq-sdk";
import { promptBytes, type buildPrompt } from "../helper/prepare-system-prompt.js";
import { ApiError } from "../utils/ApiError.js";

export const chatModel = "openai/gpt-oss-20b";
const minute = 60_000;
const day = 24 * 60 * minute;
const requests: { owner: string; time: number; tokens: number }[] = [];
let blockedUntil = 0;

export class ChatLimit extends ApiError {
  constructor(readonly seconds: number) {
    const wait = seconds < 60 ? seconds + " seconds" : Math.ceil(seconds / 60) + " minutes";
    super("AI Buddy is busy. Try again in " + wait + ".", 429);
  }
}

// One API process shares the free allowance. Reserve before opening a stream,
// including for failures, and never automatically replay a billed request.
export function reserveChat(owner: string, tokens: number, now = Date.now()) {
  while (requests.length && requests[0].time <= now - day) requests.shift();
  const recent = requests.filter(entry => entry.time > now - minute);
  const mine = recent.filter(entry => entry.owner === owner);
  const reserved = recent.reduce((sum, entry) => sum + entry.tokens, 0);
  let retry = blockedUntil;
  if (requests.length >= 95) retry = Math.max(retry, requests[0].time + day);
  if (recent.length && (recent.length >= 9 || reserved + tokens > 7600)) retry = Math.max(retry, recent[0].time + minute);
  if (mine.length >= 4) retry = Math.max(retry, mine[0].time + minute);
  if (retry > now) throw new ChatLimit(Math.ceil((retry - now) / 1000));
  const entry = { time: now, owner, tokens };
  requests.push(entry);
  return entry;
}

export async function streamReply(owner: string, prompt: ReturnType<typeof buildPrompt>, signal: AbortSignal,
  onText: (text: string) => void) {
  if (!process.env.GROQ_API_KEY) throw new ApiError("AI Buddy is temporarily unavailable.", 503);
  signal.throwIfAborted();
  const { messages, maxTokens, hint } = prompt;
  const reservation = reserveChat(owner, promptBytes(messages) + maxTokens);
  const client = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0, timeout: 25_000 });
  let answer = "";
  let reason: string | null = null;
  try {
    const stream = await client.chat.completions.create({
      model: chatModel, messages, stream: true, max_completion_tokens: maxTokens,
      reasoning_effort: "low", include_reasoning: false, temperature: 0.3,
    }, { signal });
    for await (const chunk of stream) {
      signal.throwIfAborted();
      const choice = chunk.choices[0];
      const text = choice?.delta?.content;
      if (text) {
        answer += text;
        if (!hint) onText(text);
      }
      if (choice?.finish_reason) reason = choice.finish_reason;
      const used = chunk.x_groq?.usage?.total_tokens;
      if (used) reservation.tokens = used;
    }
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof Groq.APIError && error.status === 429) {
      const wait = Number(error.headers?.get("retry-after"));
      const seconds = Number.isFinite(wait) && wait > 0 ? Math.ceil(wait) : 60;
      blockedUntil = Date.now() + seconds * 1000;
      throw new ChatLimit(seconds);
    }
    if (error instanceof Groq.APIError && (error.status === 401 || error.status === 403)) {
      throw new ApiError("AI Buddy is unavailable right now. Please try later.", 503);
    }
    throw new ApiError("AI Buddy couldn’t finish this reply. Please try again.", 503);
  }
  if (!answer.trim() || (reason !== "stop" && reason !== "length")) {
    throw new ApiError("The reply was interrupted. Please try again.", 503);
  }
  if (hint) {
    // Keep a model-generated solution out of a hint, even if it preceded the question.
    const question = answer.split(/\r?\n/).map(line => line.trim())
      .find(line => line.endsWith("?") && line.length <= 180);
    answer = question || "What is the first principle you could apply here?";
    onText(answer);
    return { answer, limited: false };
  }
  return { answer, limited: reason === "length" };
}
