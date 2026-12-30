import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import User from "../src/models/user.model.js";
import TestAttempt from "../src/models/test-attempt.model.js";
import { MockTest } from "../src/models/mock-test.model.js";
import { completeAttemptService } from "../src/services/mock-test.service.js";
import { nextStudyDay, studyDay, studyStreak } from "../src/services/streak.service.js";

const midnight = Date.parse("2026-12-25T18:30:00Z");
const day = 86_400_000;

test("mock completion credits saved answers in the grading transaction, once per student", async t => {
  const session = {};
  const owner = new mongoose.Types.ObjectId().toString();
  const id = new mongoose.Types.ObjectId().toString();
  const attempt = { _id: id, status: "in-progress", startedAt: new Date(), answers: [], score: 0 };
  const user = {};
  const query = (value: object) => ({
    select() { return this; },
    session(current: object) { assert.equal(current, session); return this; },
    async lean() { return value; },
  });
  t.mock.method(mongoose.connection, "transaction", async run => run(session));
  t.mock.method(MockTest, "findById", () => query({ duration: 120 }));
  t.mock.method(TestAttempt, "findOne", () => query(attempt));
  t.mock.method(TestAttempt, "findOneAndUpdate", (_filter, update, options) => {
    assert.equal(options.session, session);
    return query(Object.assign(attempt, update.$set));
  });
  t.mock.method(User, "findById", () => query(user));
  const writes = t.mock.method(User, "updateOne", (filter, update, options) => {
    assert.equal(filter._id, owner);
    assert.equal(options.session, session);
    Object.assign(user, update.$set);
  });
  for (const answers of [[], [{ isSkipped: true }], [{ selectedOptionIndex: 0 }], [{ selectedOptionIndex: 1 }]]) {
    Object.assign(attempt, { status: "in-progress", answers });
    await completeAttemptService(id, owner);
    await completeAttemptService(id, owner);
    assert.equal(writes.mock.callCount(), answers[0]?.selectedOptionIndex == null ? 0 : 1);
  }
  assert.equal(studyStreak(user).days, 1);
});

test("only the first completion on each IST day advances the streak", () => {
  const first = nextStudyDay({}, midnight - 1)!;
  assert.equal(first.streak, 1);
  assert.equal(first.lastStudyDay, studyDay(midnight) - 1);
  assert.equal(studyStreak(first, midnight - 1).resetsInMs, 1);
  const second = nextStudyDay(first, midnight)!;
  assert.equal(second.streak, 2);
  assert.equal(nextStudyDay(second, midnight + day - 1), null);
  assert.equal(nextStudyDay(second, midnight - 1), null);
  assert.equal(studyStreak(second, midnight).resetsInMs, day);
});

test("visits leave the count untouched and a missed day preserves the best", () => {
  assert.equal(studyStreak({}, midnight).days, 0);
  const user = { streak: 7, longestStreak: 7, lastStudyDay: studyDay(midnight) };
  assert.equal(studyStreak(user, midnight + day).days, 7);
  const missed = studyStreak(user, midnight + 2 * day);
  assert.equal(missed.days, 0);
  assert.equal(missed.brokenDays, 7);
  assert.equal(missed.best, 7);
  const restarted = nextStudyDay(user, midnight + 2 * day)!;
  assert.equal(restarted.streak, 1);
  assert.equal(restarted.longestStreak, 7);
  assert.deepEqual(restarted.recentStudyDays, [2, 0, -1, -2, -3, -4].map(offset => user.lastStudyDay + offset));
  assert.deepEqual(studyStreak(restarted, midnight + 9 * day).recentStudyDays, []);
  assert.equal(studyStreak(restarted, midnight + 2 * day).brokenDays, 0);
});
