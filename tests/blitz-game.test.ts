import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose, { Types } from "mongoose";
import User from "../src/models/user.model.js";
import BlitzSeat from "../src/models/blitz-seat.model.js";
import { blitzState } from "../src/services/blitz.service.js";
import BlitzMatch, { type BlitzGame } from "../src/models/blitz-match.model.js";
import { advanceBlitz, answerBlitz, blitzRules, leaveBlitz, projectBlitz, setConnected } from "../src/services/blitz-game.service.js";

const start = 10_000;
const end = start + 120_000;

function game(): BlitzGame {
  return {
    _id: new Types.ObjectId(), courseId: new Types.ObjectId(),
    participantIds: [new Types.ObjectId(), new Types.ObjectId()], names: ["first", "second"],
    avatars: ["avatar1", "avatar2"], matchPoints: [4, 5],
    players: [{ status: "matched", progress: 0 }, { status: "matched", progress: 0 }],
    phase: "countdown", deadline: start, startsAt: start, endsAt: end, durationSeconds: 120,
    graceMs: 15_000, rulesVersion: 2, version: 1, notifyPending: false,
    questions: Array.from({ length: 10 }, (_, i) => ({
      sourceId: new Types.ObjectId(), version: 1, fingerprint: String(i), subject: "Physics",
      prompt: "Question " + i, options: ["A", "B", "C", "D"], correctOption: 0, explanation: "Private explanation",
    })),
    answers: [],
  };
}

function view(match: BlitzGame, index: number, now = start) {
  return projectBlitz(match, String(match.participantIds[index]), now);
}

function submit(match: BlitzGame, player: number, correct: number, total: number, now: number) {
  for (let i = 0; i < total; i++) {
    const index = match.players[player].progress;
    answerBlitz(match, player, index, i < correct ? 0 : 1, player + "-" + index, now + i);
  }
}

test("Blitz finalization credits only players who answered and did not forfeit", async t => {
  const session = {};
  let match = game();
  t.mock.method(mongoose.connection, "transaction", async run => run(session));
  t.mock.method(BlitzMatch, "findOne", () => ({
    select() { return this; },
    session() { return this; },
    async lean() { return match; },
  }));
  t.mock.method(BlitzMatch, "updateOne", async () => ({ modifiedCount: 1 }));
  t.mock.method(BlitzSeat, "updateMany", async () => ({}));
  t.mock.method(User, "findById", () => ({
    select() { return this; },
    session() { return this; },
    async lean() { return {}; },
  }));
  const writes = t.mock.method(User, "updateOne", (_filter, _update, options) => {
    assert.equal(options.session, session);
  });
  const finish = () => blitzState(String(match.participantIds[0]), String(match._id));
  advanceBlitz(match, start);
  submit(match, 0, 1, 1, start + 1);
  await finish();
  await finish();
  assert.equal(writes.mock.callCount(), 1);
  assert.equal(writes.mock.calls[0].arguments[0]._id, String(match.participantIds[0]));
  match = game();
  advanceBlitz(match, start);
  submit(match, 0, 1, 1, start + 1);
  submit(match, 1, 1, 1, start + 2);
  setConnected(match, 0, false, start + 3);
  await finish();
  assert.equal(writes.mock.callCount(), 2);
  assert.equal(writes.mock.calls[1].arguments[0]._id, String(match.participantIds[1]));
});

test("the snapshot requires two distinct players and ten distinct questions", () => {
  const match = game();
  assert.equal(blitzRules.questionCount, 10);
  assert.equal(blitzRules.countdownMs, 3000);
  assert.equal(new BlitzMatch(match).validateSync(), undefined);
  assert.ok(new BlitzMatch({ ...match, participantIds: [match.participantIds[0], match.participantIds[0]] }).validateSync());
  assert.ok(new BlitzMatch({ ...match, questions: match.questions.slice(1) }).validateSync());
  assert.ok(new BlitzMatch({ ...match, questions: Array(10).fill(match.questions[0]) }).validateSync());
});

test("countdown starts automatically, and cancellation cannot race through the start boundary", () => {
  const canceled = game();
  assert.equal(view(canceled, 0).question, undefined);
  assert.equal(view(canceled, 0).opponentName, "second");
  assert.equal(view(canceled, 0).opponentAvatar, "avatar2");
  assert.equal(view(canceled, 0).opponentMatchPoints, 5);
  assert.equal(advanceBlitz(canceled, start - 1), false);
  assert.throws(() => answerBlitz(canceled, 0, 0, 0, "early", start - 1), { statusCode: 409 });
  assert.equal(leaveBlitz(canceled, 1, start - 1, "cancel"), true);
  assert.equal(advanceBlitz(canceled, end), false);
  assert.equal(view(canceled, 0).phase, "canceled");
  assert.equal(view(canceled, 1).phase, "canceled");

  const active = game();
  assert.throws(() => leaveBlitz(active, 1, start, "cancel"), { statusCode: 409 });
  assert.equal(active.phase, "active");
  assert.equal(view(active, 0).roundIndex, 0);
  assert.equal(view(active, 1).deadline, end);
});

test("each answer advances only its owner, including wrong answers and separate progress", () => {
  const match = game();
  advanceBlitz(match, start);
  assert.throws(() => projectBlitz(match, String(new Types.ObjectId()), start), { statusCode: 404 });
  assert.throws(() => answerBlitz(match, 0, 1, 0, "future", start), { statusCode: 409 });
  assert.throws(() => answerBlitz(match, 0, 0, 4, "bad", start), { statusCode: 400 });
  answerBlitz(match, 0, 0, 3, "saved", start);
  assert.throws(() => answerBlitz(match, 0, 0, 1, "duplicate", start), { statusCode: 409 });
  assert.throws(() => answerBlitz(match, 0, 1, 0, "saved", start), { statusCode: 409 });
  assert.equal(match.answers.length, 1);
  assert.equal(match.answers[0].optionIndex, 3);
  assert.equal(match.answers[0].correct, false);
  assert.equal(view(match, 0).roundIndex, 1);
  assert.equal(view(match, 1).roundIndex, 0);
  submit(match, 0, 6, 6, start + 100);
  submit(match, 1, 2, 2, start + 200);
  assert.equal(view(match, 0).question.prompt, "Question 7");
  const other = view(match, 1);
  assert.equal(other.question.prompt, "Question 2");
  assert.equal(other.opponentProgress, 7);
  assert.equal(other.progress, 2);
  assert.doesNotMatch(JSON.stringify(other), /correct|explanation|Question 3|saved|winner|result|selectedOption/);
});

test("eight correct remains pending against seven with three left, and nine beats eight", () => {
  const match = game();
  submit(match, 1, 7, 7, start + 100);
  submit(match, 0, 8, 10, start + 200);
  assert.equal(view(match, 0).phase, "pending");
  assert.equal(view(match, 0).result, undefined);
  assert.equal(view(match, 0).question, undefined);
  submit(match, 1, 2, 3, start + 500);
  assert.equal(view(match, 1).result.outcome, "win");
  assert.equal(view(match, 0).result.outcome, "loss");
  assert.equal(view(match, 0).result.me.correct, 8);
  assert.equal(view(match, 1).result.me.correct, 9);
});

test("equal scores use actual completion time, with an exact simultaneous draw", () => {
  for (const delta of [0, 1, 15000]) {
    const match = game();
    submit(match, 0, 9, 9, start + 100);
    submit(match, 1, 9, 9, start + 200);
    submit(match, 0, 0, 1, start + 300);
    submit(match, 1, 0, 1, start + 300 + delta);
    assert.equal(match.final.winner, delta ? 0 : null);
    assert.equal(view(match, 0).result.outcome, delta ? "win" : "draw");
    assert.equal(view(match, 1).result.me.completionMs, 300 + delta);
  }
});

test("ten correct secures a private victory while the opponent keeps playing", () => {
  const match = game();
  submit(match, 1, 4, 4, start + 100);
  submit(match, 0, 10, 10, start + 200);
  assert.equal(match.phase, "decided");
  const winner = view(match, 0);
  assert.equal(winner.result.outcome, "win");
  assert.equal(winner.result.me.correct, 10);
  assert.equal(winner.opponentProgress, undefined);
  assert.equal(winner.result.opponent, undefined);
  assert.equal(winner.result.review, undefined);
  assert.equal(view(match, 1).phase, "playing");
  assert.equal(view(match, 1).roundIndex, 4);
  assert.doesNotMatch(JSON.stringify(view(match, 1)), /result|correct|explanation|winner|decided|selectedOption/);
  assert.throws(() => answerBlitz(match, 0, 10, 0, "extra", start + 500), { statusCode: 409 });
  submit(match, 1, 6, 6, start + 600);
  assert.equal(match.phase, "finished");
  assert.equal(match.final.winner, 0);
  assert.equal(view(match, 1).result.outcome, "loss");
  assert.equal(view(match, 0).result.review.length, 10);
  assert.equal(view(match, 1).result.review[0].selectedOption, 0);
  const final = match.final;
  assert.equal(advanceBlitz(match, end), false);
  assert.equal(leaveBlitz(match, 0, end, "forfeit"), false);
  assert.equal(match.final, final);
});

test("a pending result becomes conclusive when the remaining player loses their chance", () => {
  const match = game();
  submit(match, 0, 8, 10, start + 100);
  submit(match, 1, 5, 6, start + 200);
  assert.equal(view(match, 0).phase, "pending");
  submit(match, 1, 0, 1, start + 300);
  assert.equal(view(match, 0).result.outcome, "win");
  assert.equal(view(match, 1).result, undefined);
  submit(match, 1, 0, 1, start + 400);
  assert.equal(match.winner, 0);
  assert.equal(view(match, 1).roundIndex, 8);

  const certain = game();
  submit(certain, 1, 5, 8, start + 100);
  submit(certain, 0, 8, 10, start + 200);
  assert.equal(view(certain, 0).result.outcome, "win");
  assert.equal(view(certain, 1).phase, "playing");
});

test("the global deadline accepts the last millisecond and times out unfinished players", () => {
  const match = game();
  submit(match, 0, 4, 10, start + 500);
  submit(match, 1, 3, 3, start + 700);
  answerBlitz(match, 1, 3, 0, "last", end - 1);
  assert.throws(() => answerBlitz(match, 1, 4, 0, "late", end), { statusCode: 409 });
  assert.equal(match.final.winner, 0);
  assert.equal(match.final.stats[1].status, "timed-out");
  assert.equal(match.final.stats[1].completionMs, end - start);
  assert.equal(match.final.stats[1].attempted, 4);
  assert.equal(view(match, 1).result.review[4].selectedOption, null);
  const expired = game();
  assert.equal(advanceBlitz(expired, end + 50_000), true);
  assert.equal(expired.final.winner, null);
  assert.equal(expired.final.stats[0].completionMs, end - start);
  assert.equal(expired.final.stats[1].completionMs, end - start);
});

test("a disconnect during countdown carries through play and reconnect restores progress", () => {
  const match = game();
  setConnected(match, 1, false, start - 100);
  advanceBlitz(match, start);
  assert.equal(match.deadline, start - 100 + match.graceMs);
  assert.equal(view(match, 0).deadline, end);
  submit(match, 0, 2, 2, start + 200);
  setConnected(match, 1, true, start + 500);
  submit(match, 1, 1, 1, start + 600);
  setConnected(match, 1, false, start + 900);
  assert.equal(setConnected(match, 1, false, start + 950), false);
  const deadline = match.deadline;
  setConnected(match, 1, true, deadline - 1);
  assert.equal(match.deadline, end);
  assert.equal(view(match, 1).roundIndex, 1);
  assert.equal(view(match, 1).opponentProgress, 2);
  assert.equal(match.answers.length, 3);
});

test("grace expiry forfeits once, two disconnected players abandon, and a decided result survives", () => {
  const match = game();
  setConnected(match, 0, false, start);
  const expiresAt = match.deadline;
  assert.equal(advanceBlitz(match, expiresAt - 1), false);
  setConnected(match, 0, true, expiresAt);
  assert.equal(match.final.winner, 1);
  assert.equal(match.final.stats[0].status, "forfeited");
  assert.equal(match.final.forfeit, true);
  const abandoned = game();
  setConnected(abandoned, 0, false, start);
  setConnected(abandoned, 1, false, start + 1000);
  advanceBlitz(abandoned, start + 15_000);
  assert.equal(abandoned.players[0].status, "forfeited");
  assert.equal(abandoned.players[1].status, "playing");
  assert.equal(abandoned.final, undefined);
  advanceBlitz(abandoned, start + 20_000);
  assert.equal(abandoned.phase, "abandoned");
  assert.equal(abandoned.final, undefined);
  const won = game();
  submit(won, 0, 10, 10, start + 500);
  setConnected(won, 0, false, start + 900);
  setConnected(won, 1, false, start + 1000);
  advanceBlitz(won, end + 50_000);
  assert.equal(won.final.winner, 0);
  assert.equal(won.final.stats[0].status, "finished");
});

test("a player returning between staggered grace expiries wins without reinstating an expired player", () => {
  const match = game();
  setConnected(match, 0, false, start);
  setConnected(match, 1, false, start + 1000);
  setConnected(match, 0, true, start + 15_001);
  assert.equal(view(match, 0).phase, "pending");
  assert.equal(view(match, 0).question, undefined);
  setConnected(match, 1, true, start + 15_500);
  assert.equal(match.final.winner, 1);
  assert.equal(match.final.forfeit, true);
  assert.equal(match.final.stats[0].status, "forfeited");
});

test("manual forfeits preserve the winner and only reveal released questions", () => {
  const match = game();
  submit(match, 0, 1, 1, start + 100);
  leaveBlitz(match, 1, start + 200, "forfeit");
  assert.equal(match.final.winner, 0);
  assert.equal(view(match, 1).result.review.length, 2);
  assert.equal(view(match, 1).result.review[0].selectedOption, null);
  assert.equal(view(match, 0).result.review[0].selectedOption, 0);
});

test("old saved results preserve the prior timing metric without a fabricated completion time", () => {
  const match = game();
  match.rulesVersion = 1;
  match.phase = "finished";
  match.final = {
    winner: 0, noContest: false, reason: "Legacy", reviewCount: 1,
    stats: [0, 1].map(player => ({ correct: 1 - player, attempted: 1, averageCorrectMs: 2000 })) as BlitzGame["final"]["stats"],
  };
  assert.equal(view(match, 0).result.me.averageCorrectMs, 2000);
  assert.equal(view(match, 0).result.me.completionMs, null);
  assert.equal(view(match, 0).result.me.status, "legacy");
});
