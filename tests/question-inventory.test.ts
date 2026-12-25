import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import mongoose from "mongoose";
import Course from "../src/models/course.model.js";
import Question from "../src/models/questions.model.js";
import QuestionInventory from "../src/models/question-inventory.model.js";
import User from "../src/models/user.model.js";
import TestAttempt from "../src/models/test-attempt.model.js";
import { buildConfiguration, getQuestionConfiguration, isEligibleQuestion, recommendSubject, selectQuestions, type InventoryQuestion } from "../src/services/question-inventory.service.js";

const id = () => new mongoose.Types.ObjectId();
const course = { _id: id(), name: "NEET", questionCount: 10, testDuration: 600 };
const options = ["A", "B", "C", "D"].map((label, index) => ({ label, text: `Option ${label}`, isCorrect: index === 0 }));
const question = (overrides: Partial<InventoryQuestion> = {}): InventoryQuestion => ({
  _id: id(), importId: String(id()), subject: "Physics", topic: "Motion", pyqYear: 2024,
  sourcePdf: "paper.pdf", sourcePage: "1", sourceQuestionNumber: "1", sourceType: "PYQ", isVerified: true,
  type: "single_correct", text: "Which answer is correct?", options, correctMarks: 4, negativeMarks: 1,
  difficulty: "medium", normalization: { paperHash: "a".repeat(64), contentHash: "b".repeat(64),
    bookletCode: "Q4", answerSource: { kind: "answer_key", evidence: "1 -> A" }, expectedQuestions: 3 },
  ...overrides,
});

test("eligibility mirrors supported sourced single-answer imports and required assets", () => {
  const q = question();
  assert.equal(isEligibleQuestion(q), true);
  for (const invalid of [
    { isVerified: false }, { sourceType: "ADMIN" }, { importId: undefined }, { sourcePage: "" },
    { type: "multiple_correct" }, { type: "passage_based" }, { negativeMarks: 0 },
    { options: options.map(o => ({ ...o, text: "same" })) },
    { options: options.map(o => ({ ...o, isCorrect: true })) },
    { normalization: { ...q.normalization, withdrawalReason: "Withdrawn" } },
    { normalization: { ...q.normalization, answerSource: { kind: "manual", evidence: "A" } } },
    { hasDiagram: true },
  ]) assert.equal(isEligibleQuestion({ ...q, ...invalid }), false, JSON.stringify(invalid));
  assert.equal(isEligibleQuestion({ ...q, type: "match_the_following" }), true);
  assert.equal(isEligibleQuestion({ ...q, type: "passage_based", passageText: "Read this passage." }), true);
  assert.equal(isEligibleQuestion({ ...q, normalization: { ...q.normalization, reviewed: true,
    answerSource: { kind: "manual", evidence: "Reviewed answer A" } } }), true);
  const diagram = { ...q, hasDiagram: true, diagramRef: "/media/pyq/paper/q1-asset-1-1234567890.png" };
  assert.equal(isEligibleQuestion(diagram, () => false), false);
  assert.equal(isEligibleQuestion(diagram, () => true), true);
  assert.equal(isEligibleQuestion({ ...diagram, diagramRef: "/media/pyq/../bad.png" }, () => true), false);
});

test("inventory distinguishes verified and usable counts, removes duplicate import IDs, and reports each dimension", () => {
  const first = question({ updatedAt: new Date(1) });
  const duplicate = { ...first, _id: id(), updatedAt: new Date(2), isVerified: false };
  const accepted = question({ subject: "Botany", topic: "Cells", pyqYear: 2022, difficulty: "easy" });
  const demo = question({ importId: undefined, sourcePdf: undefined, difficulty: "hard" });
  const snapshot = buildConfiguration(course, [first, duplicate, accepted, demo]);
  assert.equal(snapshot.totalQuestions, 3);
  assert.equal(snapshot.verifiedQuestions, 2);
  assert.equal(snapshot.availableQuestions, 1);
  assert.equal(snapshot.years.find(y => y.year === 2024).availableQuestions, 0);
  assert.equal(snapshot.subjects.find(s => s.name === "Biology").topics[0].availableQuestions, 1);
  assert.equal(snapshot.difficulties.find(d => d.difficulty === "easy").availableQuestions, 1);
  assert.equal(snapshot.difficulties.find(d => d.difficulty === "hard").availableQuestions, 0);
  assert.equal(snapshot.papers.every(p => !p.complete), true);
  assert.doesNotMatch(JSON.stringify(snapshot), /isCorrect|answerSource|contentHash|Option A/);
});

test("paper coverage uses contiguous distinct numbers and expected count; benchmark remains independently gated", () => {
  const paper = [1, 2, 3].map(n => question({ sourceQuestionNumber: String(n) }));
  const complete = buildConfiguration(course, paper).papers[0];
  assert.equal(complete.expectedQuestions, 3);
  assert.equal(complete.complete, true);
  assert.equal(complete.benchmarkPaper, null);
  assert.equal(buildConfiguration(course, paper.slice(1)).papers[0].complete, false);
  assert.equal(buildConfiguration(course, [paper[0], paper[1], { ...paper[2], sourceQuestionNumber: "2" }]).papers[0].complete, false);
  assert.equal(buildConfiguration(course, [paper[0], paper[1], { ...paper[2], isVerified: false }]).papers[0].complete, false);
  assert.equal(buildConfiguration(course, [paper[0], { ...paper[1], normalization: { ...paper[1].normalization, expectedQuestions: 4 } }]).papers[0].expectedQuestions, null);
});

test("practice selection has exact count and proportional duration even across uneven year pools", () => {
  const records = [question({ pyqYear: 2022 }), ...Array.from({ length: 5 }, () => question({ pyqYear: 2024 })), question({ isVerified: false })];
  const selected = selectQuestions(course, records, { pyqYears: [2022, 2024, 2024], questionCount: 6 });
  assert.equal(new Set(selected.questions.map(String)).size, 6);
  assert.equal(selected.duration, 360);
  assert.deepEqual(selected.years, [2022, 2024]);
  assert.throws(() => selectQuestions(course, records, { pyqYears: [2022], questionCount: 2 }), /Only 1 eligible/);
  assert.throws(() => selectQuestions(course, records, { subject: "Physics", questionCount: 11 }), /between 1 and 10/);
  assert.throws(() => selectQuestions(course, records, { mode: "subject", subject: "Physics", pyqYears: [2024], questionCount: 1 }), /Choose years or subjects/);
  assert.equal(selectQuestions(course, records, { subject: "Physics", pyqYears: [2024], questionCount: 1 }).questions.length, 1);
  assert.equal(selectQuestions(course, records, { topic: "Motion", difficulty: "medium", questionCount: 1 }).questions.length, 1);
  const longer = { ...course, questionCount: 200, testDuration: 12000 };
  assert.equal(buildConfiguration(longer, records).maxPracticeQuestions, 180);
  assert.equal(selectQuestions(longer, records, { mode: "quick", questionCount: 5 }).duration, 300);
  assert.throws(() => selectQuestions(course, records, { subject: "Physics", difficulty: "adaptive", questionCount: 1 }), /Adaptive/);
  assert.equal(selectQuestions(course, [question({ subject: "Zoology" })], { subject: "Biology", questionCount: 1 }).questions.length, 1);
});

// When the reviewed source manifest is present in the monorepo, exercise the
// actual 180-item fingerprint and final key without connecting to MongoDB.
const e1Manifest = new URL("../../normalized/neet-2020-31ff7e7d0fd1.reviewed.json", import.meta.url);
test("reviewed E1 manifest enables original sequence and duration, but a withdrawn or changed answer disables it", { skip: !existsSync(e1Manifest) }, () => {
  const { paper, questions } = JSON.parse(readFileSync(e1Manifest, "utf8"));
  const records: InventoryQuestion[] = questions.map(q => question({
    importId: q.id, sourceQuestionNumber: q.number, pyqYear: paper.year, sourcePdf: paper.file,
    subject: q.subject, topic: q.topic, type: q.type, text: q.text, passageText: q.passageText,
    matchLists: q.matchLists,
    options: [...q.options].sort((a, b) => a.label.localeCompare(b.label)).map(o => ({ label: o.label, text: o.text, isCorrect: q.answer.labels.includes(o.label) })),
    diagrams: q.assets.map(a => ({ ref: a.ref, description: a.description, page: a.page })),
    hasDiagram: q.assets.length > 0,
    diagramRef: q.assets[0]?.ref,
    normalization: { paperHash: paper.sha256, contentHash: q.contentHash, bookletCode: paper.bookletCode,
      expectedQuestions: paper.expectedQuestions, answerSource: q.answer.source },
  }));
  assert.equal(buildConfiguration(course, records).papers[0].benchmarkPaper, "neet-2020-e1");
  const selection = selectQuestions(course, [...records].reverse(), { benchmarkPaper: "neet-2020-e1" });
  assert.equal(selection.duration, 10800);
  const differentPracticePolicy = { ...course, correctMarks: 2, negativeMarks: 0.5 };
  const independentPaper = buildConfiguration(differentPracticePolicy, records).papers[0];
  assert.equal(independentPaper.benchmarkPaper, "neet-2020-e1");
  assert.equal(independentPaper.maximumMarks, 720);
  assert.equal(independentPaper.correctMarks, 4);
  assert.equal(independentPaper.negativeMarks, 1);
  assert.equal(selectQuestions(differentPracticePolicy, records, { mode: "full", benchmarkPaper: independentPaper.benchmarkPaper }).questions.length, 180);
  assert.deepEqual(selection.questions.map(String), [...records].sort((a, b) => Number(a.sourceQuestionNumber) - Number(b.sourceQuestionNumber)).map(q => String(q._id)));
  assert.equal(buildConfiguration(course, [{ ...records[0], isVerified: false }, ...records.slice(1)]).papers[0].benchmarkPaper, null);
  const changed = { ...records[0], options: records[0].options.map(o => ({ ...o, isCorrect: o.label === "A" })) };
  assert.equal(buildConfiguration(course, [changed, ...records.slice(1)]).papers[0].benchmarkPaper, null);
  assert.equal(buildConfiguration(course, [{ ...records[0], text: records[0].text + " Changed." }, ...records.slice(1)]).papers[0].benchmarkPaper, null);
});

test("configuration enforces enrollment before reading, and every successful read rebuilds the stored snapshot", async t => {
  let enrolled = false;
  let records = [question()];
  const userId = String(id());
  const permission = t.mock.method(User, "exists", async (filter: any) => {
    assert.deepEqual(filter, { _id: userId, course: String(course._id) });
    return enrolled ? { _id: userId } : null;
  });
  t.mock.method(Course, "findById", () => {
    const query = { select: () => query, session: () => query, lean: async () => course };
    return query;
  });
  t.mock.method(mongoose.connection, "transaction", async fn => fn({}));
  const reads = t.mock.method(Question.collection, "find", () => ({ toArray: async () => records }));
  t.mock.method(TestAttempt, "find", () => {
    const query = { sort: () => query, limit: () => query, select: () => query, lean: async () => [] };
    return query;
  });
  const writes = t.mock.method(QuestionInventory, "updateOne", async () => ({ matchedCount: 1 }));
  await assert.rejects(getQuestionConfiguration(String(course._id), userId), { statusCode: 403 });
  assert.equal(reads.mock.callCount(), 0);
  enrolled = true;
  assert.equal((await getQuestionConfiguration(String(course._id), userId)).availableQuestions, 1);
  records = [...records, question(), question({ isVerified: false })];
  const updated = await getQuestionConfiguration(String(course._id), userId);
  assert.equal(updated.availableQuestions, 2);
  assert.equal(updated.totalQuestions, 3);
  assert.equal(writes.mock.callCount(), 2);
  assert.equal(writes.mock.calls[1].arguments[1].$set.unverifiedQuestions, 1);
  assert.equal(permission.mock.callCount(), 3);
});

test("quick and mistake practice use future course rules and preserve its subject names", () => {
  const future = { ...course, name: "Foundation", correctMarks: 2, negativeMarks: 0.5 };
  const items = [question({ subject: "Zoology", correctMarks: 2, negativeMarks: 0.5 }),
    question({ subject: "Reading comprehension", correctMarks: 2, negativeMarks: 0.5 }), question()];
  const inventory = buildConfiguration(future, items);
  assert.equal(inventory.availableQuestions, 2);
  assert.equal(inventory.correctMarks, 2);
  assert.equal(inventory.negativeMarks, 0.5);
  assert.equal(inventory.subjects.find(s => s.name === "Zoology").availableQuestions, 1);
  assert.equal(selectQuestions(future, items, { mode: "quick" }).questions.length, 2);
  assert.deepEqual(selectQuestions(future, items, { mode: "mistakes", sourceAttemptId: String(id()) }, undefined,
    new Set(items.slice(1).map(q => String(q._id)))).questions, [items[1]._id]);
  assert.throws(() => selectQuestions(future, items, { mode: "mistakes", sourceAttemptId: String(id()) }, undefined, new Set()), /No eligible/);
  assert.equal(recommendSubject(inventory, [{ subjects: [{ subject: "Zoology", correct: 1, incorrect: 3 }] }]), undefined);
  assert.equal(recommendSubject(inventory, [{ subjects: [{ subject: "Zoology", correct: 1, incorrect: 4 }] }]).subject, "Zoology");
});
