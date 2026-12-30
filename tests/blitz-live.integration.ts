import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import express from "express";
import mongoose from "mongoose";
import { io, type Socket } from "socket.io-client";
import type { BlitzState } from "../src/services/blitz-game.service.js";
import { TEST_CREATION_SOURCE_TYPE } from "../src/types/global.enums.js";
import Course from "../src/models/course.model.js";
import User from "../src/models/user.model.js";
import Attempt from "../src/models/test-attempt.model.js";
import Job from "../src/models/mock-test-generation-job.model.js";
import Question from "../src/models/blitz-question.model.js";
import Match from "../src/models/blitz-match.model.js";
import Seat from "../src/models/blitz-seat.model.js";
import Request from "../src/models/blitz-request.model.js";

const request = () => ({ requestId: randomUUID() });

async function send(socket: Socket, event: string, body: object, expectedCode?: number): Promise<BlitzState> {
  const ack = await socket.timeout(8_000).emitWithAck(event, body);
  if (expectedCode) {
    assert.equal(ack.ok, false, event);
    assert.equal(ack.code, expectedCode, event);
    return;
  }
  assert.equal(ack.ok, true, event + " failed: " + ack.message);
  return ack.state;
}

function nextState(socket: Socket, matches: (state: BlitzState) => boolean) {
  return new Promise<BlitzState>((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off("blitz:state", receive);
      reject(new Error("Missing player state notification"));
    }, 8_000);
    function receive(state: BlitzState) {
      if (!matches(state)) return;
      clearTimeout(timeout);
      socket.off("blitz:state", receive);
      resolve(state);
    }
    socket.on("blitz:state", receive);
  });
}

async function waitForDisconnect(matchId: string, count: number) {
  for (let i = 0; i < 100; i++) {
    const match = await Match.findById(matchId).select("players").lean();
    if (match.players.filter(player => player.disconnectedAt != null).length === count) return;
    await delay(25);
  }
  assert.fail("Disconnected player status was not persisted");
}

test("Blitz HTTP and WebSocket lifecycle on an isolated replica set", { timeout: 90_000 }, async t => {
  const uri = process.env.BLITZ_TEST_MONGO_URI;
  assert.ok(uri, "Provide BLITZ_TEST_MONGO_URI for a dedicated test replica set");
  const dbName = "blitz_test_" + randomUUID().replaceAll("-", "");
  process.env.NODE_ENV = "test";
  process.env.JWT_ACCESS_SECRET_KEY = randomUUID();
  process.env.JWT_REFRESH_SECRET_KEY = randomUUID();
  process.env.CLIENT_URL = "http://localhost:8100";
  process.env.AUTH_COOKIE_SAME_SITE = "lax";
  process.env.BLITZ_DURATION_SECONDS = "120";
  process.env.BLITZ_RECONNECT_GRACE_MS = "15000";
  const { generateAccessToken } = await import("../src/utils/generate-token.js");
  const { authMiddleware } = await import("../src/middlewares/auth.middleware.js");
  const { globalErrorHandler } = await import("../src/middlewares/error-handler.middleware.js");
  const { default: routes } = await import("../src/routes/blitz.route.js");
  const { attachBlitz } = await import("../src/realtime/blitz.socket.js");
  const { createMockTestGenerationJob } = await import("../src/services/mock-test.service.js");
  const { blitzTick, blitzActivity } = await import("../src/services/blitz.service.js");

  const app = express();
  app.use("/api/blitz", authMiddleware, routes);
  app.use(globalErrorHandler);
  let origin: string;
  const sockets: Socket[] = [];
  let live: ReturnType<typeof attachBlitz>;
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    if (live) await live.close();
    try {
      if (mongoose.connection.db?.databaseName === dbName) await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5_000 });
  assert.equal(mongoose.connection.db.databaseName, dbName);
  await Promise.all([Course, User, Question, Match, Seat, Request, Attempt, Job].map(model => model.createIndexes()));
  const [physics, chemistry, disabled] = await Course.create([
    { name: "Physics", blitz: { enabled: true } },
    { name: "Chemistry", blitz: { enabled: true } },
    { name: "Disabled" },
  ]);
  const courseId = String(physics._id);
  const otherId = String(chemistry._id);
  for (const course of [physics, chemistry]) {
    await Question.insertMany(Array.from({ length: 12 }, (_, i) => ({
      courseId: course._id, subject: course.name, difficulty: "easy",
      prompt: course.name + " question " + i, options: ["One", "Two", "Three", "Four"],
      fingerprint: String(i), explanation: "Private explanation", correctOption: 0,
      provenance: "Synthetic test", reviewedAt: new Date(), reviewedBy: "Fixture",
      status: i < 10 ? "verified" : i === 10 ? "draft" : "withdrawn",
    })));
  }
  const startServer = async () => {
    const server = createServer(app);
    live = attachBlitz(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    origin = "http://127.0.0.1:" + address.port;
  };
  await startServer();
  const connect = async (token: string) => {
    const socket = io(origin + "/blitz", {
      transports: ["websocket"], forceNew: true, reconnection: false, autoConnect: false, auth: { token },
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
      socket.connect();
    });
    return socket;
  };
  const student = async (userName: string, course = [physics._id]) => {
    const sid = randomUUID();
    const email = userName + "@example.test";
    const user = await User.create({ userName, email, googleId: randomUUID(), role: "student", course,
      isUserVerified: true, authSessionId: sid });
    const token = generateAccessToken({ _id: user._id, email, role: "student", sid });
    const read = (path: string) => fetch(origin + "/api/blitz/" + path, {
      headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(5_000),
    });
    return { user, token, read, socket: await connect(token) };
  };
  const [a, b, c, d] = await Promise.all([
    student("alice"), student("bob"), student("casey", [physics._id, disabled._id]), student("dev", [chemistry._id]),
  ]);
  const join = (id: string) => ({ courseId: id, ...request() });
  const sync = (socket: Socket, matchId?: string) => send(socket, "match:sync", matchId ? { matchId } : {});
  const config = (id: string) => c.read("configuration?courseId=" + id);

  assert.equal((await fetch(origin + "/api/blitz/state")).status, 401);
  assert.equal((await config(otherId)).status, 403);
  assert.deepEqual((await (await config(String(disabled._id))).json()).data.durations, []);
  const standard = (await (await config(courseId)).json()).data;
  assert.deepEqual(standard.durations, [120]);
  assert.equal(standard.questionCount, 10);
  await Question.updateOne({ courseId, fingerprint: "9" }, { status: "withdrawn" });
  assert.deepEqual((await (await config(courseId)).json()).data.durations, []);
  await send(c.socket, "queue:join", join(courseId), 409);
  await Question.updateOne({ courseId, fingerprint: "9" }, { status: "verified" });
  await send(c.socket, "queue:join", join(otherId), 403);
  await send(c.socket, "queue:join", { ...join(courseId), userId: String(a.user._id) }, 400);

  const mock = { userId: String(c.user._id), courseId, isPublic: false, mode: "quick" as const,
    sourceType: TEST_CREATION_SOURCE_TYPE.USER_CREATED };
  const outstanding = await Attempt.create({ userId: c.user._id, status: "ready" });
  await send(c.socket, "queue:join", join(courseId), 409);
  await Attempt.updateOne({ _id: outstanding._id }, { status: "abandoned" });
  const pendingJob = await Job.create({ userId: c.user._id, status: "queued", payload: mock });
  await send(c.socket, "queue:join", join(courseId), 409);
  await Job.updateOne({ _id: pendingJob._id }, { status: "failed" });

  const waiting = join(courseId);
  const [long, different] = await Promise.all([
    send(c.socket, "queue:join", waiting), send(d.socket, "queue:join", join(otherId)),
  ]);
  assert.equal(long.phase, "waiting");
  assert.equal(different.phase, "waiting");
  assert.equal(long.matchPoints, 5);
  assert.equal(different.matchPoints, 5);
  assert.equal(long.deadline, undefined);
  assert.equal((await send(c.socket, "queue:join", waiting)).version, long.version);
  await assert.rejects(createMockTestGenerationJob(mock), { statusCode: 409 });
  await send(c.socket, "queue:cancel", request());
  await send(c.socket, "queue:join", join(courseId));
  await Seat.updateOne({ _id: c.user._id }, { $unset: { socketId: 1 }, $set: { expiresAt: Date.now() - 1 } });
  await blitzTick();
  assert.equal((await sync(c.socket)).phase, "canceled");
  await send(a.socket, "queue:join", { ...join(courseId), matchPoints: 10 }, 400);
  await send(a.socket, "queue:join", { ...join(courseId), durationSeconds: 60 }, 400);
  const joinA = join(courseId);
  assert.equal((await send(a.socket, "queue:join", joinA)).phase, "waiting");
  const second = await send(b.socket, "queue:join", join(courseId));
  const first = await sync(a.socket);
  assert.equal(first.phase, "countdown");
  assert.equal(second.phase, "countdown");
  assert.equal(first.startsAt, second.startsAt);
  assert.equal(first.endsAt, second.endsAt);
  assert.equal(first.endsAt - first.startsAt, 120_000);
  assert.equal(first.questionCount, 10);
  assert.equal(first.matchId, second.matchId);
  assert.equal(await Match.countDocuments(), 1);
  assert.equal((await sync(c.socket)).phase, "canceled");
  assert.equal((await sync(d.socket)).phase, "waiting");
  const matchId = first.matchId;
  assert.equal((await send(a.socket, "queue:join", joinA)).matchId, matchId);
  assert.equal((await c.read("matches/" + matchId)).status, 404);
  await send(c.socket, "match:sync", { matchId }, 404);
  assert.equal((await a.read("matches/" + matchId + "/result")).status, 409);
  assert.equal(first.question, undefined);
  assert.doesNotMatch(JSON.stringify(first), /correctOption|Private explanation|@example.test/);
  await assert.rejects(createMockTestGenerationJob({ ...mock, userId: String(a.user._id) }), { statusCode: 409 });
  await send(a.socket, "queue:join", join(courseId), 409);
  const submit = (socket: Socket, id: string, roundIndex: number, optionIndex = 0) =>
    send(socket, "match:answer", { matchId: id, roundIndex, optionIndex, ...request() });
  const answer = { matchId, roundIndex: 0, optionIndex: 1, ...request() };
  await send(a.socket, "match:answer", answer, 409);
  await delay(Math.max(0, first.startsAt - Date.now()) + 50);
  const [roundA, roundB] = await Promise.all([sync(a.socket, matchId), sync(b.socket, matchId)]);
  assert.equal(roundA.phase, "playing");
  assert.equal(roundA.deadline, first.endsAt);
  assert.deepEqual(roundA.question, roundB.question);
  assert.doesNotMatch(JSON.stringify(roundA), /correctOption|Private explanation|winner/);
  await send(a.socket, "match:leave", { matchId, intent: "cancel", ...request() }, 409);
  await send(a.socket, "match:answer", { ...answer, roundIndex: 8 }, 409);
  await send(a.socket, "match:answer", { ...answer, acceptedAt: 0 }, 400);
  await send(a.socket, "match:answer", { ...answer, optionIndex: 5 }, 400);
  await send(c.socket, "match:answer", { ...answer, ...request() }, 404);

  const [receipt, push] = await Promise.all([
    send(a.socket, "match:answer", answer),
    nextState(b.socket, state => state.phase === "playing" && state.opponentProgress === 1),
  ]);
  assert.equal(receipt.roundIndex, 1);
  assert.equal(receipt.progress, 1);
  assert.equal(push.roundIndex, 0);
  assert.equal(push.progress, 0);
  assert.deepEqual(push.question, roundB.question);
  assert.doesNotMatch(JSON.stringify(push), /correctOption|selectedOption|Private explanation|winner|correct|result/);
  assert.equal((await send(a.socket, "match:answer", answer)).progress, 1);
  await send(a.socket, "match:answer", { ...answer, optionIndex: 0 }, 409);
  await send(a.socket, "match:answer", { ...answer, ...request() }, 409);
  const replaced = new Promise<void>(resolve => a.socket.once("blitz:replaced", resolve));
  const tab = await connect(a.token);
  await sync(tab, matchId);
  await Promise.race([replaced, delay(5000).then(() => assert.fail("The older tab was not replaced"))]);
  assert.equal(a.socket.connected, false);
  tab.disconnect();
  await waitForDisconnect(matchId, 1);
  const firstB = await submit(b.socket, matchId, 0, 1);
  assert.equal(firstB.roundIndex, 1);
  assert.deepEqual(firstB.question, receipt.question);
  const reconnect = await connect(a.token);
  const restored = await sync(reconnect, matchId);
  assert.equal(restored.roundIndex, 1);
  assert.equal(restored.deadline, first.endsAt);
  assert.deepEqual(restored.question, receipt.question);
  await waitForDisconnect(matchId, 0);
  assert.equal((await (await a.read("state")).json()).data.progress, 1);

  // Alice finishes with eight. Bob can still score nine, so her result must wait.
  for (let i = 1; i < 10; i++) {
    const state = await submit(reconnect, matchId, i, i === 1 ? 1 : 0);
    if (i === 9) {
      assert.equal(state.phase, "pending");
      assert.equal(state.result, undefined);
      assert.equal(state.question, undefined);
    }
  }
  assert.equal((await a.read("matches/" + matchId + "/result")).status, 409);
  const early = nextState(reconnect, state => state.phase === "finished");
  const stillPlaying = await submit(b.socket, matchId, 1, 1);
  assert.equal(stillPlaying.phase, "playing");
  assert.equal(stillPlaying.roundIndex, 2);
  assert.equal(stillPlaying.opponentProgress, 10);
  assert.doesNotMatch(JSON.stringify(stillPlaying), /winner|result|correctOption|Private explanation|decided/);
  const victory = await early;
  assert.equal(victory.result.outcome, "win");
  assert.equal(victory.result.me.correct, 8);
  assert.equal(victory.result.opponent, undefined);
  assert.equal(victory.result.review, undefined);
  assert.equal((await b.read("matches/" + matchId + "/result")).status, 409);
  assert.equal((await blitzActivity(String(a.user._id), courseId)).played, 0);
  assert.equal((await Match.findById(matchId).lean()).phase, "decided");
  const decided = await Match.findById(matchId).select("+winner +final").lean();
  assert.equal(String(decided.participantIds[decided.winner]), String(a.user._id));
  assert.equal(decided.final, undefined);
  await send(reconnect, "queue:join", join(courseId), 409);
  for (let i = 2; i < 10; i++) {
    const state = await submit(b.socket, matchId, i);
    assert.equal(state.phase, i === 9 ? "finished" : "playing");
  }
  const result = (await (await a.read("matches/" + matchId + "/result")).json()).data;
  assert.equal(result.result.outcome, "win");
  assert.equal(result.result.me.attempted, 10);
  assert.equal(result.result.review.length, 10);
  assert.equal(result.result.review[0].correctOption, 0);
  assert.equal(result.result.opponent.correct, 8);
  assert.equal((await sync(b.socket, matchId)).result.outcome, "loss");
  await Promise.all([blitzTick(), sync(reconnect, matchId), sync(b.socket, matchId)]);
  assert.equal((await send(reconnect, "match:answer", answer)).version, result.version);
  assert.equal(await Seat.countDocuments({ matchId, status: "closed" }), 2);
  const activity = await blitzActivity(String(a.user._id), courseId);
  assert.equal(activity.played, 1);
  assert.equal(activity.wins, 1);
  assert.equal(activity.accuracy, 80);
  assert.equal(String(activity.recent[0].matchId), matchId);
  assert.doesNotMatch(JSON.stringify(activity), /correctOption|Private explanation|Question/);
  assert.equal((await blitzActivity(String(b.user._id), courseId)).losses, 1);
  assert.equal((await blitzActivity(String(c.user._id), courseId)).played, 0);
  assert.equal((await blitzActivity(String(a.user._id), otherId)).played, 0);
  assert.equal((await c.read("matches/" + matchId + "/result")).status, 404);

  // Three simultaneous joins create one countdown, and cancellation releases both seats.
  const fresh = await Promise.all([student("erin"), student("felix"), student("gia")]);
  const nextPlayers = fresh.map(player => player.socket);
  await Promise.all(nextPlayers.map(socket => send(socket, "queue:join", join(courseId))));
  const next = await Promise.all(nextPlayers.map(socket => sync(socket)));
  assert.equal(next.filter(state => state.phase === "waiting").length, 1);
  const paired = next.filter(state => state.phase === "countdown");
  assert.equal(paired.length, 2);
  assert.equal(paired[0].matchId, paired[1].matchId);
  assert.equal(await Match.countDocuments(), 2);
  const pairedId = paired[0].matchId;
  const canceler = nextPlayers[next.findIndex(state => state.phase === "countdown")];
  await send(canceler, "match:leave", { matchId: pairedId, intent: "cancel", ...request() });
  await blitzTick();
  assert.equal((await sync(canceler, pairedId)).phase, "canceled");
  assert.equal(await Seat.countDocuments({ matchId: pairedId, status: "closed" }), 2);
  await send(nextPlayers[next.findIndex(state => state.phase === "waiting")], "queue:cancel", request());

  // Seed older and excluded games around ten eligible results. The rated student
  // is the second participant, with scores of 4/5 and 6/10 worth 8 and 6 points.
  const rated = await student("hari", [physics._id, chemistry._id]);
  const history = (index: number, correct: number, durationSeconds: number, course = physics,
    flags: { noContest?: boolean; forfeit?: boolean; reason?: string } = {}) => ({
    courseId: course._id, durationSeconds, phase: "finished" as const,
    participantIds: [fresh[0].user._id, rated.user._id], names: ["erin", "hari"],
    createdAt: new Date(1_000_000 + index * 1000),
    final: {
      winner: flags.noContest ? null : 1, noContest: false, reason: "Fixture", ...flags,
      stats: [
        { correct: 0, attempted: 0, averageCorrectMs: null },
        { correct, attempted: correct, averageCorrectMs: correct ? 1000 : null },
      ],
      reviewCount: durationSeconds / 12,
    },
  });
  await Match.collection.insertMany([
    history(0, 0, 60),
    ...Array.from({ length: 10 }, (_, i) => i % 2 ? history(i + 1, 4, 60) : history(i + 1, 6, 120)),
    history(11, 0, 60, chemistry),
    history(12, 0, 60, physics, { noContest: true }),
    history(13, 0, 60, physics, { forfeit: true }),
    history(14, 0, 60, physics, { reason: "A player left during play and forfeited the match." }),
  ]);
  const ratedSeat = await send(rated.socket, "queue:join", join(courseId));
  assert.equal(ratedSeat.matchPoints, 7);
  assert.equal((await Seat.findById(rated.user._id).lean()).matchPoints, 7);
  const novice = await send(c.socket, "queue:join", join(courseId));
  assert.equal(novice.matchPoints, 5);
  assert.equal(novice.phase, "waiting");
  assert.equal((await sync(rated.socket)).phase, "waiting");
  await Seat.updateOne({ _id: rated.user._id }, { joinedAt: Date.now() - 11_000 });
  await blitzTick();
  const [widened, opponentState] = await Promise.all([sync(rated.socket), sync(c.socket)]);
  assert.equal(widened.phase, "countdown");
  assert.equal(opponentState.matchId, widened.matchId);
  await send(rated.socket, "match:leave", { matchId: widened.matchId, intent: "cancel", ...request() });
  // Let pending cancellation notifications settle before testing revocation on a new command.
  await delay(650);
  await User.updateOne({ _id: b.user._id }, { $unset: { authSessionId: "" } });
  await send(b.socket, "match:sync", { matchId }, 401);

  const startBattle = async (name: string) => {
    const [left, right] = await Promise.all([student(name + "one"), student(name + "two")]);
    await send(left.socket, "queue:join", join(courseId));
    const match = await send(right.socket, "queue:join", join(courseId));
    assert.equal(match.phase, "countdown");
    const id = match.matchId;
    // Move the whole scheduled window together in the isolated fixture. The
    // first battle above exercises the real countdown with no clock changes.
    const startsAt = Date.now() - 50;
    await Match.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, {
      $set: { startsAt, deadline: startsAt, endsAt: startsAt + 120_000 },
    });
    const [one, two] = await Promise.all([sync(left.socket, id), sync(right.socket, id)]);
    assert.equal(one.phase, "playing");
    assert.equal(two.phase, "playing");
    return { left, right, id, endsAt: one.endsAt };
  };

  const simultaneous = await startBattle("simultaneous");
  const { left, right, id } = simultaneous;
  for (let i = 0; i < 9; i++) {
    await Promise.all([submit(left.socket, id, i), submit(right.socket, id, i)]);
  }
  const finalAnswer = { matchId: id, roundIndex: 9, optionIndex: 0, ...request() };
  await Promise.all([
    send(left.socket, "match:answer", finalAnswer),
    send(left.socket, "match:answer", finalAnswer),
    submit(right.socket, id, 9, 1),
  ]);
  const finalGame = await Match.findById(id).select("+answers +final").lean();
  assert.equal(finalGame.phase, "finished");
  assert.equal(finalGame.answers.length, 20);
  assert.equal((await sync(left.socket, id)).result.outcome, "win");
  assert.equal((await sync(right.socket, id)).result.outcome, "loss");
  assert.equal((await blitzActivity(String(left.user._id), courseId)).played, 1);

  const timed = await startBattle("timer");
  await submit(timed.left.socket, timed.id, 0);
  await Match.collection.updateOne({ _id: new mongoose.Types.ObjectId(timed.id) }, {
    $set: { endsAt: Date.now() - 1, deadline: Date.now() - 1 },
  });
  await Promise.all([
    blitzTick(),
    send(timed.right.socket, "match:answer", { matchId: timed.id, roundIndex: 0, optionIndex: 0, ...request() }, 409),
    sync(timed.left.socket, timed.id),
  ]);
  const timedResult = await sync(timed.right.socket, timed.id);
  assert.equal(timedResult.result.outcome, "loss");
  assert.equal(timedResult.result.me.attempted, 0);
  assert.equal(timedResult.result.me.status, "timed-out");
  assert.equal(timedResult.result.review.length, 10);

  const lost = await startBattle("lost");
  lost.left.socket.disconnect();
  await waitForDisconnect(lost.id, 1);
  await submit(lost.right.socket, lost.id, 0);
  const expired = Date.now() - 16_000;
  await Match.updateOne({ _id: lost.id, "players.disconnectedAt": { $exists: true } }, {
    $set: { "players.$.disconnectedAt": expired, deadline: expired + 15_000 },
  });
  await blitzTick();
  assert.equal((await sync(lost.right.socket, lost.id)).result.outcome, "win");
  assert.equal((await Match.findById(lost.id).select("+final").lean()).final.forfeit, true);

  const abandoned = await startBattle("abandoned");
  abandoned.left.socket.disconnect();
  abandoned.right.socket.disconnect();
  await waitForDisconnect(abandoned.id, 2);
  await Match.updateOne({ _id: abandoned.id }, {
    $set: { "players.$[].disconnectedAt": expired, deadline: expired + 15_000 },
  });
  await blitzTick();
  const abandonedGame = await Match.findById(abandoned.id).select("+final +winner").lean();
  assert.equal(abandonedGame.phase, "abandoned");
  assert.equal(abandonedGame.winner, undefined);
  assert.equal((await blitzActivity(String(abandoned.left.user._id), courseId)).played, 0);
  assert.equal(await Seat.countDocuments({ matchId: abandoned.id, status: "closed" }), 2);

  const restart = await startBattle("restart");
  const saved = await submit(restart.left.socket, restart.id, 0);
  await live.close();
  await startServer();
  const resumed = await connect(restart.left.token);
  const resumedState = await sync(resumed, restart.id);
  assert.equal(resumedState.phase, "playing");
  assert.equal(resumedState.deadline, restart.endsAt);
  assert.equal(resumedState.progress, 1);
  assert.deepEqual(resumedState.question, saved.question);
  const forfeited = await send(resumed, "match:leave", { matchId: restart.id, intent: "forfeit", ...request() });
  assert.equal(forfeited.result.outcome, "loss");
});
