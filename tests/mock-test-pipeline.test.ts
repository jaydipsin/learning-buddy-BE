import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import { gradeAttempt } from "../src/services/attempt-result.service.js";
import { canonicalJobPayload, getAttemptDeadline, nextAnswerState } from "../src/services/mock-test.service.js";
import { TEST_CREATION_SOURCE_TYPE } from "../src/types/global.enums.js";

test("prepared duration and legacy deadlines use the persisted server deadline when present", () => {
  const createdAt = new Date(1_000);
  assert.equal(getAttemptDeadline({ createdAt }, 60), 61_000);
  assert.equal(getAttemptDeadline({ createdAt, startedAt: new Date(2_000) }, 60), 62_000);
  assert.equal(getAttemptDeadline({ createdAt, startedAt: new Date(2_000), expiresAt: new Date(90_000) }, 60), 90_000);
});

test("answer revisions preserve the latest selection and accept identical stale retries", () => {
  const desired = { selectedOptionIndex: 1, markedForReview: true };
  assert.deepEqual(nextAnswerState(undefined, desired, 0), { identical: false, revision: 1 });
  const saved = { ...desired, isSkipped: false, revision: 1 };
  assert.deepEqual(nextAnswerState(saved, desired, 0), { identical: true, revision: 1 });
  assert.throws(() => nextAnswerState(saved, { ...desired, selectedOptionIndex: 0 }, 0), { statusCode: 409 });
  assert.throws(() => nextAnswerState(saved, desired, 5), { statusCode: 409 });
  assert.deepEqual(nextAnswerState(saved, { selectedOptionIndex: null, markedForReview: false }, 1), { identical: false, revision: 2 });
});

test("generation request identity ignores persisted object ordering and ObjectId representation", () => {
  const userId = new mongoose.Types.ObjectId();
  const payload = { courseId: String(new mongoose.Types.ObjectId()), userId: String(userId), isPublic: false,
    sourceType: TEST_CREATION_SOURCE_TYPE.USER_CREATED, mode: "quick" as const, questionCount: 5 };
  const persisted = { questionCount: 5, mode: payload.mode, sourceType: payload.sourceType, isPublic: false,
    userId, courseId: payload.courseId };
  assert.equal(canonicalJobPayload(payload), canonicalJobPayload(persisted as unknown as typeof payload));
  assert.notEqual(canonicalJobPayload(payload), canonicalJobPayload({ ...payload, questionCount: 6 }));
});

test("frozen grading uses the saved options and course marks, with accuracy based on answered questions", () => {
  const ids = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
  const snapshots = ids.map(_id => ({ _id, subject: "Reading comprehension", topic: "Evidence", text: "Original question",
    options: [{ label: "A", text: "Original correct option", isCorrect: true }, { label: "B", text: "Original distractor", isCorrect: false }] }));
  const answers = [{ questionId: ids[0], selectedOptionIndex: 0, isCorrect: false }, { questionId: ids[1], selectedOptionIndex: 1, isCorrect: true }];
  const test = { title: "Foundation practice", duration: 90, course: new mongoose.Types.ObjectId(), questions: ids.map(questionId => ({ questionId, marks: 2, negativeMarks: 0.5 })) };
  const { result, review } = gradeAttempt(ids, answers, test, snapshots, true);
  assert.equal(result.marks, 1.5);
  assert.equal(result.maximum, 6);
  assert.equal(result.accuracy, 50);
  assert.deepEqual([result.correct, result.incorrect, result.unanswered], [1, 1, 1]);
  assert.deepEqual(review[0].correctLabels, ["A"]);
  assert.equal(review[0].prompt, "Original question");
  assert.equal(result.benchmark, null);
});
