import type { Request, Response } from "express";
import { ApiError } from "../utils/ApiError.js";
import { chatPrompt, chatScope, recentChat, saveExchange, type ChatRequest } from "../services/chat.service.js";
import { ChatLimit, streamReply } from "../services/groq-chat.js";
import { clearMemory, readMemory, writeMemory } from "../services/chat-memory.service.js";

const active = new Set<string>();

export async function chatHistory(req: Request, res: Response) {
  const scope = await chatScope(String(req.user._id));
  const [messages, memory] = await Promise.all([recentChat(scope), readMemory(scope)]);
  res.set("Cache-Control", "private, no-store").json({ data: { courseId: String(scope.course), messages, memory } });
}

export async function updateChatMemory(req: Request, res: Response) {
  const { courseId, revision, memory } = req.body;
  const scope = await chatScope(String(req.user._id), courseId);
  const saved = await writeMemory(scope, { ...memory, revision });
  res.set("Cache-Control", "private, no-store").json({ data: saved });
}

export async function clearChatMemory(req: Request, res: Response) {
  const scope = await chatScope(String(req.user._id), req.body.courseId);
  const saved = await clearMemory(scope, req.body.revision);
  res.set("Cache-Control", "private, no-store").json({ data: saved });
}

export async function chatWithAIMentor(req: Request, res: Response) {
  const userId = String(req.user._id);
  const request: ChatRequest = req.body;
  if (active.has(userId)) throw new ApiError("Wait for your current reply to finish.", 409);
  active.add(userId);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  res.once("close", cancel);
  const timeout = setTimeout(cancel, 35_000);
  const structured = req.get("Accept") === "application/x-ndjson";
  const send = (frame: object) => res.write(JSON.stringify(frame) + "\n");
  try {
    const scope = await chatScope(userId, request.courseId);
    const { prompt, nextNote } = await chatPrompt(scope, request);
    res.set({
      "Content-Type": structured ? "application/x-ndjson; charset=utf-8" : "text/plain; charset=utf-8",
      "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no",
    });
    const reply = await streamReply(userId, prompt, controller.signal, text => {
      if (structured) send({ delta: text });
      else res.write(text);
    });
    controller.signal.throwIfAborted();
    const question = request.review ? "Question " + request.review.number + " · " + request.message : request.message;
    const memory = await saveExchange(scope, question, reply.answer, nextNote(reply.answer));
    if (structured) send({ done: true, limited: reply.limited, memory });
    res.end();
  } catch (error) {
    if (res.destroyed) return;
    const failure = error instanceof ApiError ? error : new ApiError("AI Buddy is temporarily unavailable. Try again.", 503);
    if (!res.headersSent) {
      if (failure instanceof ChatLimit) res.set("Retry-After", String(failure.seconds));
      res.status(failure.statusCode).json({ message: failure.message });
    } else if (structured) {
      send({ error: failure.message });
      res.end();
    } else res.destroy();
  } finally {
    clearTimeout(timeout);
    res.off("close", cancel);
    active.delete(userId);
  }
}
