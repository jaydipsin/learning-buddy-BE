import assert from "node:assert/strict";
import { test } from "node:test";
import Groq from "groq-sdk";
import { buildPrompt, inputBytes, promptBytes, studyFacts } from "../src/helper/prepare-system-prompt.js";
import { chatPrompt, chatRequest, chatScope, saveExchange } from "../src/services/chat.service.js";
import { ChatLimit, reserveChat, streamReply } from "../src/services/groq-chat.js";
import User from "../src/models/user.model.js";
import ChatSession from "../src/models/chat.model.js";
import Course from "../src/models/course.model.js";
import TestAttempt from "../src/models/test-attempt.model.js";
import mongoose from "mongoose";
import ChatMemory from "../src/models/chat-memory.model.js";
import { emptyMemory, nextMemory, editMemory, writeMemory, clearMemory } from "../src/services/chat-memory.service.js";

const courseId = "0123456789abcdef01234567";
const userId = "abcdef0123456789abcdef01";
const facts = studyFacts("NEET");

test("bound inputs and never accept a client-supplied identity, history or system prompt", () => {
  for (const body of [{ message: " " }, { message: "a".repeat(801) }, { message: "क".repeat(600) },
    { message: "hello", userId }, { message: "hello", history: [] }, { message: "hello", model: "custom" },
    { message: "hello", review: { attemptId: courseId, number: -1 } }]) {
    assert.equal(chatRequest.safeParse(body).success, false);
  }
  assert.equal(chatRequest.parse({ message: "  How?  " }).message, "How?");
});

test("the prompt fits the input budget and uses only the newest complete turns", () => {
  const history = Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 ? "assistant" as const : "user" as const, content: "step " + i,
  }));
  const { messages: prompt, maxTokens } = buildPrompt("Why?", facts, history)!;
  assert.equal(maxTokens, 256);
  assert.equal(buildPrompt("Explain step by step", facts, [])!.maxTokens, 448);
  assert.equal(buildPrompt("Why?", facts, [], { answer: "B" })!.maxTokens, 384);
  assert.deepEqual(prompt.slice(1, -1).map(m => m.content), ["step 18", "step 19"]);
  assert.match(String(prompt.at(-1)?.content), /Why\?$/);
  assert.doesNotMatch(String(prompt[0].content), /NEET|Physics/);
  history[19].content = "字".repeat(1500);
  const short = buildPrompt("Why?", facts, history)!.messages;
  assert.equal(short.length, 2);
  assert.ok(promptBytes(short) <= inputBytes);
  assert.equal(buildPrompt("Why?", facts, [], { text: "x".repeat(inputBytes) }), null);
});

test("context uses only the student's enrolled course, graded results and requested review item", async t => {
  const query = (value: unknown) => ({
    select() { return this; }, limit() { return this; }, sort() { return this; }, async lean() { return value; },
  });
  t.mock.method(User, "findById", () => query({ activeCourse: courseId, course: [courseId], email: "private@test.invalid" }));
  await assert.rejects(chatScope(userId, userId), { statusCode: 409 });
  const scope = await chatScope(userId, courseId);
  t.mock.method(Course, "findById", () => query({ name: "NEET" }));
  t.mock.method(ChatSession, "findOne", () => query(null));
  t.mock.method(ChatMemory, "findOne", () => query(null));
  const attempts = t.mock.method(TestAttempt, "find", filter => {
    assert.equal(filter.userId, userId);
    assert.equal(filter["result.courseId"], courseId);
    return query([{ result: { subjects: [{ subject: "Physics", correct: 1, incorrect: 4 }], topics: [],
      correct: 1, incorrect: 4, unanswered: 0, marks: 0, maximum: 20 } }]);
  });
  const review = t.mock.method(TestAttempt, "findOne", filter => {
    assert.equal(filter.userId, userId);
    assert.equal(filter["result.courseId"], courseId);
    return query({ review: [{ prompt: "Find speed", selected: "A", options: [{ label: "A", text: "2" }],
      correctLabels: ["B"], diagrams: [] }] });
  });
  const request = { message: "Explain", review: { attemptId: courseId, number: 2 } };
  const prompt = JSON.stringify(await chatPrompt(scope, request));
  assert.match(prompt, /Find speed/);
  assert.equal(attempts.mock.callCount(), 0);
  assert.doesNotMatch(prompt, /Physics|marks/);
  const personal = JSON.stringify(await chatPrompt(scope, { message: "What are my weak areas?" }));
  assert.match(personal, /Physics 1\/5/);
  assert.equal(attempts.mock.callCount(), 1);
  assert.doesNotMatch(prompt, /private@test|0123456789abcdef/);
  review.mock.mockImplementation(() => query(null));
  await assert.rejects(chatPrompt(scope, request), { statusCode: 404 });
  const write = t.mock.method(ChatSession, "updateOne", async () => ({}));
  t.mock.method(mongoose.connection, "transaction", async fn => fn({}));
  t.mock.method(ChatMemory, "updateOne", async () => ({ upsertedCount: 1 }));
  await saveExchange(scope, "One", "Two", emptyMemory);
  const [filter, update] = write.mock.calls[0].arguments;
  assert.equal(filter.userId, userId);
  assert.equal(update.$push.messages.$slice, -6);
});

test("a returning student can resume a lesson without recent messages", () => {
  const memory = nextMemory(emptyMemory, "I understand velocity, but acceleration confuses me. Give me hints first.",
    "What changes when the velocity increases?");
  assert.equal(memory.style, "hint");
  assert.equal(memory.topic, "acceleration");
  const continued = buildPrompt("Let's continue", facts, [], undefined, memory)!;
  assert.match(JSON.stringify(continued.messages), /velocity increases/);
  assert.match(String(continued.messages[0].content), /one hint/);
  assert.doesNotMatch(String(continued.messages[0].content), /Answer first/);
  assert.equal(continued.maxTokens, 160);
  assert.equal(buildPrompt("Show me the answer", facts, [], undefined, memory)!.hint, false);
  const fresh = buildPrompt("Explain mitosis", facts, [], undefined, memory)!;
  assert.doesNotMatch(JSON.stringify(fresh.messages), /acceleration|velocity/);
  assert.equal(nextMemory(memory, "Why?", "Try a simpler example.").topic, "acceleration");
  assert.equal(nextMemory(memory, "Option B", "Correct!").topic, "acceleration");
  assert.equal(nextMemory(memory, "Give me hints first", "Sure.").topic, "acceleration");
  assert.match(String(buildPrompt("Give me hints first", facts, [])!.messages[0].content), /one hint/);
  assert.equal(nextMemory(memory, "Explain mitosis", "Cell division.").topic, "mitosis");
});

test("memory edits reject client ownership, clear scoped history and reject stale saves", async t => {
  const { revision, ...memory } = emptyMemory;
  assert.equal(editMemory.safeParse({ courseId, revision, memory, userId }).success, false);
  const owner = { userId, course: new mongoose.Types.ObjectId(courseId) };
  const session = {};
  t.mock.method(mongoose.connection, "transaction", async fn => fn(session));
  const changes = t.mock.method(ChatMemory, "updateOne", async () => ({ matchedCount: 1 }));
  const deletes = t.mock.method(ChatSession, "deleteMany", async () => ({}));
  const cleared = await clearMemory(owner, 2);
  assert.deepEqual(cleared, { ...emptyMemory, revision: 3 });
  assert.deepEqual(deletes.mock.calls[0].arguments, [owner, { session }]);
  assert.deepEqual(changes.mock.calls[0].arguments[0], { ...owner, revision: 2 });
  changes.mock.mockImplementation(async () => ({ matchedCount: 0, upsertedCount: 0 }));
  await assert.rejects(writeMemory(owner, { ...emptyMemory, revision: 2 }), { statusCode: 409 });
});

test("Groq streams only the answer, caps output and refuses incomplete streams", async t => {
  const previous = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = "test-only";
  t.after(() => { if (previous) process.env.GROQ_API_KEY = previous; else delete process.env.GROQ_API_KEY; });
  const create = t.mock.method(Groq.Chat.Completions.prototype, "create", async function* (options) {
    assert.equal(options.model, "openai/gpt-oss-20b");
    assert.equal(options.max_completion_tokens, 256);
    assert.equal(options.include_reasoning, false);
    yield { choices: [{ delta: { reasoning: "ignored", content: "5 m/s" } }] };
    yield { choices: [{ delta: {}, finish_reason: "stop" }], x_groq: { usage: { total_tokens: 100 } } };
  });
  const run = () => streamReply(userId, buildPrompt("How?", facts, [])!, new AbortController().signal, () => {});
  assert.deepEqual(await run(), { answer: "5 m/s", limited: false });
  create.mock.mockImplementation(async function* () { yield { choices: [{ delta: { content: "partial" } }] }; });
  await assert.rejects(run(), { statusCode: 503 });
  create.mock.mockImplementation(async () => { throw new Groq.APIError(429, {}, "", new Headers({ "retry-after": "12" })); });
  await assert.rejects(run(), { statusCode: 429, seconds: 12 });
  await assert.rejects(run(), { statusCode: 429 });
  assert.equal(create.mock.callCount(), 3);
});

test("per-student, shared token and daily limits reset without automatic retries", () => {
  const now = Date.now() + 2 * 86_400_000;
  for (let i = 0; i < 4; i++) reserveChat("one", 1000, now);
  assert.throws(() => reserveChat("one", 1000, now), ChatLimit);
  assert.throws(() => reserveChat("two", 4000, now), ChatLimit);
  reserveChat("two", 2000, now);
  for (let i = 0; i < 90; i++) reserveChat("two", 1000, now + (i + 1) * 60_000);
  assert.throws(() => reserveChat("two", 1000, now + 91 * 60_000), ChatLimit);
  reserveChat("one", 1000, now + 86_400_000);
});
