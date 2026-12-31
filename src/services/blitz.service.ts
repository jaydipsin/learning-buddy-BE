import mongoose, { type ClientSession } from "mongoose";
import BlitzMatch, { type BlitzGame } from "../models/blitz-match.model.js";
import BlitzQuestion from "../models/blitz-question.model.js";
import BlitzRequest from "../models/blitz-request.model.js";
import BlitzSeat from "../models/blitz-seat.model.js";
import Course from "../models/course.model.js";
import MockTestGenerationJob from "../models/mock-test-generation-job.model.js";
import TestAttempt from "../models/test-attempt.model.js";
import User from "../models/user.model.js";
import { publicAvatar } from "../utils/public-avatar.js";
import { ApiError } from "../utils/ApiError.js";
import { getActiveAttemptService } from "./mock-test.service.js";
import { requireNoBlitzActivity } from "./blitz-activity.service.js";
import { recordStudyDay } from "./streak.service.js";
import { matchPoints, selectPair } from "./blitz-matchmaking.js";
import {
  advanceBlitz, answerBlitz, blitzRules, forfeitReason, leaveBlitz, playerIndex, projectBlitz, setConnected, type BlitzState,
} from "./blitz-game.service.js";

const privateFields = "+questions +answers +final +winner";
const fifo = { joinedAt: 1, _id: 1 } as const;
type Command = "queue:join" | "queue:cancel" | "match:answer" | "match:leave";
interface Payload {
  requestId: string;
  courseId?: string;
  matchId?: string;
  roundIndex?: number;
  optionIndex?: number;
  intent?: "cancel" | "forfeit";
}

function publicName(name: string) {
  const value = name?.trim();
  return value && /^[\p{L}\p{N}\p{M} ._-]+$/u.test(value) ? [...value].slice(0, 32).join("") : "Opponent";
}

function checkId(id: string) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new ApiError("Invalid Blitz identifier", 400);
}

function eligible(courseId: string) {
  return { courseId: new mongoose.Types.ObjectId(courseId), status: "verified",
    reviewedAt: { $type: "date" }, reviewedBy: { $type: "string", $ne: "" } } as const;
}

export async function blitzConfiguration(userId: string, courseId: string) {
  checkId(courseId);
  if (!await User.exists({ _id: userId, course: courseId, role: "student", isUserVerified: true })) {
    throw new ApiError("You are not enrolled in this course", 403);
  }
  const course = await Course.findById(courseId).select("blitz").lean();
  if (!course) throw new ApiError("Course not found", 404);
  const count = course.blitz?.enabled ? await BlitzQuestion.countDocuments(eligible(courseId)) : 0;
  const durations = count >= blitzRules.questionCount ? [blitzRules.durationSeconds] : [];
  return { courseId, durations, rulesVersion: 2, questionCount: blitzRules.questionCount };
}

// Only finished games from this course contribute to the Blitz card. Keep the
// review and private question snapshots out of the dashboard response.
export async function blitzActivity(userId: string, courseId: string) {
  const playerId = new mongoose.Types.ObjectId(userId);
  const [activity] = await BlitzMatch.aggregate([
    { $match: { participantIds: playerId, courseId: new mongoose.Types.ObjectId(courseId), phase: "finished" } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $project: {
      createdAt: 1, durationSeconds: 1, winner: "$final.winner", noContest: "$final.noContest",
      possible: { $size: { $ifNull: ["$questions", []] } },
      player: { $indexOfArray: ["$participantIds", playerId] },
      stats: { $arrayElemAt: ["$final.stats", { $indexOfArray: ["$participantIds", playerId] }] },
    } },
    { $set: { outcome: { $switch: { branches: [
      { case: "$noContest", then: "no-contest" },
      { case: { $eq: ["$winner", null] }, then: "draw" },
      { case: { $eq: ["$winner", "$player"] }, then: "win" },
    ], default: "loss" } } } },
    { $facet: {
      recent: [{ $limit: 5 }, { $project: { _id: 0, matchId: "$_id", date: "$createdAt", durationSeconds: 1, outcome: 1 } }],
      totals: [{ $match: { noContest: false } }, { $group: {
        _id: null, played: { $sum: 1 }, wins: { $sum: { $cond: [{ $eq: ["$outcome", "win"] }, 1, 0] } },
        draws: { $sum: { $cond: [{ $eq: ["$outcome", "draw"] }, 1, 0] } },
        correct: { $sum: "$stats.correct" }, possible: { $sum: "$possible" },
      } }],
    } },
  ]);
  const totals = activity.totals[0];
  const played = totals?.played ?? 0, wins = totals?.wins ?? 0, draws = totals?.draws ?? 0;
  return { courseId, played, wins, draws, losses: played - wins - draws,
    accuracy: totals?.possible ? 100 * totals.correct / totals.possible : null, recent: activity.recent };
}

// Every join and reconciliation pass takes the same course write lock. This
// prevents two concurrent transactions from both observing an empty queue.
async function lockCourse(courseId: string, session: ClientSession) {
  return Course.findByIdAndUpdate(courseId, { $inc: { blitzQueueVersion: 1 } },
    { session, timestamps: false }).select("blitz").lean();
}

async function recentPoints(userId: string, courseId: string, session: ClientSession) {
  // Older matches recorded a forfeit only in the reason field.
  const games = await BlitzMatch.find({
    participantIds: userId, courseId, phase: "finished", "final.noContest": false,
    "final.forfeit": { $ne: true }, "final.reason": { $ne: forfeitReason },
  }).select("participantIds durationSeconds rulesVersion +final").sort({ createdAt: -1, _id: -1 })
    .limit(10).session(session).lean();
  return matchPoints(games.map(game => ({
    correct: game.final.stats[playerIndex(game, userId)].correct,
    questionCount: game.rulesVersion === 2 ? blitzRules.questionCount : undefined,
    durationSeconds: game.durationSeconds,
  })));
}

async function pair(courseId: string, durationSeconds: number, session: ClientSession) {
  const now = Date.now();
  const waiting = await BlitzSeat.find({ courseId, durationSeconds, status: "waiting",
    socketId: { $exists: true }, expiresAt: { $exists: false } }).sort(fifo).session(session).lean();
  const pair = selectPair(waiting, now);
  if (!pair) return [];
  const ids = pair.map(seat => seat._id);
  const students = await User.find({ _id: { $in: ids }, course: courseId, role: "student",
    isUserVerified: true }).select("userName avatar").session(session).lean();
  const profiles = new Map(students.map(student => [String(student._id), student]));
  const unavailable = ids.filter(id => !profiles.has(String(id)));
  if (unavailable.length) {
    await BlitzSeat.updateMany({ _id: { $in: unavailable } }, {
      $set: { status: "closed", notifyPending: true }, $inc: { version: 1 },
    }, { session });
    return unavailable.map(String);
  }
  const questions = await BlitzQuestion.aggregate([
    { $match: eligible(courseId) },
    { $sample: { size: blitzRules.questionCount } },
    { $project: { _id: 0, sourceId: "$_id", version: 1, fingerprint: 1, subject: 1, topicId: 1,
      prompt: 1, options: 1, correctOption: 1, explanation: 1 } },
  ]).session(session);
  if (questions.length !== blitzRules.questionCount) {
    // A withdrawal can invalidate a previously eligible queue during recovery.
    await BlitzSeat.updateMany({ _id: { $in: ids }, status: "waiting" },
      { $set: { status: "closed", notifyPending: true }, $inc: { version: 1 } }, { session });
    return ids.map(String);
  }
  const startsAt = Date.now() + blitzRules.countdownMs;
  const [game] = await BlitzMatch.create([{
    courseId, durationSeconds, participantIds: ids,
    names: ids.map(id => publicName(profiles.get(String(id)).userName)),
    avatars: ids.map(id => publicAvatar(profiles.get(String(id)).avatar)),
    matchPoints: pair.map(seat => seat.matchPoints ?? 5), questions,
    phase: "countdown", startsAt, endsAt: startsAt + durationSeconds * 1000,
    graceMs: blitzRules.graceMs, deadline: startsAt, notifyPending: true,
  }], { session });
  const assigned = await BlitzSeat.updateMany({ _id: { $in: ids }, status: "waiting", socketId: { $exists: true } },
    { $set: { status: "assigned", matchId: game._id, notifyPending: false }, $inc: { version: 1 } }, { session });
  if (assigned.modifiedCount !== 2) throw new ApiError("Queue changed. Please try again.", 409);
  return ids.map(String);
}

async function join(userId: string, body: Payload, session: ClientSession, socketId: string) {
  const { courseId } = body;
  const { durationSeconds } = blitzRules;
  checkId(courseId);
  const member = await User.updateOne({ _id: userId, course: courseId, role: "student", isUserVerified: true },
    { $inc: { mockTestGenerationVersion: 1 } }, { session, timestamps: false });
  if (!member.matchedCount) throw new ApiError("You are not enrolled in this course", 403);
  const course = await lockCourse(courseId, session);
  if (!course?.blitz?.enabled ||
    await BlitzQuestion.countDocuments(eligible(courseId)).session(session) < blitzRules.questionCount) {
    throw new ApiError("Blitz is unavailable for this format", 409);
  }
  const seat = await BlitzSeat.findById(userId).session(session).lean();
  if (seat?.status === "waiting" && (seat.expiresAt == null || seat.expiresAt > Date.now())) {
    if (String(seat.courseId) === courseId && seat.durationSeconds === durationSeconds) return [];
    throw new ApiError("Cancel your current queue entry first", 409);
  }
  await requireNoBlitzActivity(userId, session);
  // Resolve expired attempts first. An outstanding attempt whose paper is
  // missing still reserves the student's slot until it is explicitly closed.
  if (await getActiveAttemptService(userId, session) ||
    await TestAttempt.exists({ userId, status: { $in: ["ready", "in-progress"] } }).session(session) ||
    await MockTestGenerationJob.exists({ userId, status: { $in: ["queued", "running"] } }).session(session)) {
    throw new ApiError("Finish or discard your mock test before joining Blitz", 409);
  }
  const points = await recentPoints(userId, courseId, session);
  const now = Date.now();
  await BlitzSeat.updateOne({ _id: userId }, {
    $set: { courseId, durationSeconds, matchPoints: points, status: "waiting",
      joinedAt: now, socketId, notifyPending: true },
    $unset: { matchId: 1, expiresAt: 1 }, $inc: { version: 1 },
  }, { upsert: true, session, setDefaultsOnInsert: false });
  return [userId, ...await pair(courseId, durationSeconds, session)];
}

async function saveGame(game: BlitzGame, session: ClientSession, previousWinner: number | undefined) {
  const { phase, deadline, players, winner, answers, final } = game;
  if (previousWinner != null && winner !== previousWinner) throw new ApiError("Battle outcome is final", 409);
  const write = await BlitzMatch.updateOne({ _id: game._id, version: game.version }, {
    $set: { phase, deadline, players, answers, final, notifyPending: true,
      ...(winner != null && previousWinner == null ? { winner } : {}) },
    ...(deadline === undefined ? { $unset: { deadline: 1 } } : {}),
    $inc: { version: 1 },
  }, { session });
  if (!write.modifiedCount) throw new ApiError("Match changed. Sync and try again.", 409);
  game.version++;
  if (phase === "finished" && !final.noContest) {
    // A fast winner may already have left. Use each player's own finish time,
    // including the original deadline for a timed-out player.
    for (const [index, player] of players.entries()) {
      if (player.status === "forfeited" || player.progress === 0) continue;
      // A forfeit can end the match before the other player submits their last answer.
      const finishedAt = player.completedAt ?? players[1 - index].completedAt;
      if (finishedAt != null) await recordStudyDay(String(game.participantIds[index]), finishedAt, session);
    }
  }
  if (phase === "finished" || phase === "canceled" || phase === "abandoned") {
    await BlitzSeat.updateMany({ matchId: game._id, status: "assigned" },
      { $set: { status: "closed" }, $inc: { version: 1 } }, { session });
  }
}

async function getMatch(matchId: string, userId: string, session: ClientSession) {
  checkId(matchId);
  const game = await BlitzMatch.findOne({ _id: matchId, participantIds: userId })
    .select(privateFields).session(session).lean<BlitzGame>();
  if (!game) throw new ApiError("Blitz match not found", 404);
  return game;
}

// A transport can disappear without ending a game. Only the current socket
// can mark its own seat disconnected. A replacement invalidates old callbacks.
export async function blitzConnection(userId: string, socketId: string, connected: boolean) {
  await mongoose.connection.transaction(async session => {
    const seat = await BlitzSeat.findById(userId).select("+socketId").session(session).lean();
    if (!seat || seat.status === "closed" || (!connected && seat.socketId !== socketId)) return;
    const now = Date.now();
    if (seat.status === "waiting") {
      if (seat.durationSeconds !== blitzRules.durationSeconds || (seat.expiresAt != null && seat.expiresAt <= now)) {
        await BlitzSeat.updateOne({ _id: userId }, { $set: { status: "closed" }, $unset: { socketId: 1 } }, { session });
        return;
      }
      const update = connected
        ? { $set: { socketId }, $unset: { expiresAt: 1 } }
        : { $unset: { socketId: 1 }, $set: { expiresAt: now + blitzRules.graceMs } };
      await BlitzSeat.updateOne({ _id: userId }, { ...update, $inc: { version: 1 } }, { session });
      return;
    }
    const game = await getMatch(String(seat.matchId), userId, session);
    const previousWinner = game.winner;
    if (setConnected(game, playerIndex(game, userId), connected, now)) await saveGame(game, session, previousWinner);
    if (game.deadline != null) {
      await BlitzSeat.updateOne({ _id: userId }, connected ? { $set: { socketId } } : { $unset: { socketId: 1 } }, { session });
    }
  });
}

// Socket IDs are process-local. On restart, recover their seats before admitting
// new connections. Subsequent syncs preserve the original game deadline.
export async function recoverBlitzConnections() {
  const seats = BlitzSeat.find({ status: { $in: ["waiting", "assigned"] }, socketId: { $exists: true } })
    .select("+socketId").lean().cursor();
  for await (const seat of seats) await blitzConnection(String(seat._id), seat.socketId, false);
}

async function play(userId: string, event: Command, body: Payload, session: ClientSession) {
  const game = await getMatch(body.matchId, userId, session);
  const player = playerIndex(game, userId);
  const now = Date.now();
  const previousWinner = game.winner;
  if (event === "match:answer") {
    answerBlitz(game, player, body.roundIndex, body.optionIndex, body.requestId, now);
    await saveGame(game, session, previousWinner);
  } else if (leaveBlitz(game, player, now, body.intent)) {
    await saveGame(game, session, previousWinner);
  }
  return { state: projectBlitz(game, userId, now), affected: game.participantIds.map(String) };
}

export async function blitzCommand(userId: string, event: Command, body: Payload, socketId: string) {
  const id = userId + ":" + body.requestId;
  const command = JSON.stringify([event, body.courseId, body.matchId, body.roundIndex,
    body.optionIndex, body.intent]);
  const replay = (receipt: { command: string }) => {
    if (receipt.command !== command) throw new ApiError("Request ID already used for a different command", 409);
    return { affected: [] as string[] };
  };
  try {
    return await mongoose.connection.transaction(async session => {
      const receipt = await BlitzRequest.findById(id).session(session).lean();
      if (receipt) return replay(receipt);
      const seat = await BlitzSeat.findById(userId).select("+socketId").session(session).lean();
      if (seat && seat.status !== "closed" && seat.socketId !== socketId) {
        throw new ApiError("This Blitz session has been replaced", 409);
      }
      await BlitzRequest.create([{ _id: id, command }], { session });
      if (event === "queue:join") return { affected: await join(userId, body, session, socketId) };
      if (event === "queue:cancel") {
        const canceled = await BlitzSeat.updateOne({ _id: userId, status: "waiting", socketId },
          { $set: { status: "closed", notifyPending: true }, $inc: { version: 1 } }, { session });
        if (!canceled.modifiedCount) throw new ApiError("You are no longer waiting for an opponent", 409);
        return { affected: [userId] };
      }
      return play(userId, event, body, session);
    });
  } catch (error) {
    // Two concurrent deliveries of one request may race on the receipt index.
    if (error.code === 11000) {
      const receipt = await BlitzRequest.findById(id).lean();
      if (receipt) return replay(receipt);
    }
    throw error;
  }
}

export async function blitzState(userId: string, matchId?: string): Promise<BlitzState> {
  return mongoose.connection.transaction(async session => {
    let targetId = matchId;
    if (!targetId) {
      const seat = await BlitzSeat.findById(userId).session(session).lean();
      const serverTime = Date.now();
      if (!seat) return { phase: "idle", serverTime };
      if (!seat.matchId) {
        if (seat.status === "waiting" && (seat.expiresAt == null || seat.expiresAt > serverTime)) {
          return { phase: "waiting", serverTime, courseId: String(seat.courseId),
            durationSeconds: seat.durationSeconds, matchPoints: seat.matchPoints ?? 5, version: seat.version };
        }
        return { phase: "canceled", serverTime, version: seat.version };
      }
      targetId = String(seat.matchId);
    }
    const game = await getMatch(targetId, userId, session);
    const now = Date.now();
    const previousWinner = game.winner;
    if (advanceBlitz(game, now)) await saveGame(game, session, previousWinner);
    return projectBlitz(game, userId, now);
  });
}

// A bounded pass recovers deadlines and pending deliveries after restarts.
// Versioned clears cannot consume a newer update written during the pass.
export async function blitzTick(deliver?: (users: string[]) => Promise<void>) {
  const users = new Set<string>();
  const now = Date.now();
  const due = await BlitzMatch.find({ deadline: { $lte: now } }).sort({ deadline: 1 }).limit(50)
    .select("participantIds").lean();
  for (const match of due) await blitzState(String(match.participantIds[0]), String(match._id));
  const expired = await BlitzSeat.find({ status: "waiting", expiresAt: { $lte: now } })
    .sort({ expiresAt: 1 }).limit(50).lean();
  for (const seat of expired) {
    await BlitzSeat.updateOne({ _id: seat._id, version: seat.version, status: "waiting", expiresAt: { $lte: now } },
      { $set: { status: "closed", notifyPending: true }, $inc: { version: 1 } });
  }
  // Recheck expanding score ranges without repeatedly locking courses whose
  // queues have no compatible players. Re-select under the transaction lock.
  const waiting = await BlitzSeat.find({ status: "waiting", socketId: { $exists: true }, expiresAt: { $exists: false } })
    .select("courseId durationSeconds joinedAt matchPoints").sort(fifo).lean();
  const queues = new Map<string, typeof waiting>();
  for (const seat of waiting) {
    const key = String(seat.courseId) + ":" + seat.durationSeconds;
    if (!queues.has(key)) queues.set(key, []);
    queues.get(key).push(seat);
  }
  let checked = 0;
  for (const queue of queues.values()) {
    if (!selectPair(queue, now, () => 0)) continue;
    const { courseId, durationSeconds } = queue[0];
    await mongoose.connection.transaction(async session => {
      const course = await lockCourse(String(courseId), session);
      if (course?.blitz?.enabled && durationSeconds === blitzRules.durationSeconds) {
        await pair(String(courseId), durationSeconds, session);
      }
    });
    if (++checked === 10) break;
  }
  const games = await BlitzMatch.find({ notifyPending: true }).limit(50).select("participantIds version").lean();
  const seats = await BlitzSeat.find({ notifyPending: true }).limit(50).select("version").lean();
  for (const game of games) game.participantIds.forEach(id => users.add(String(id)));
  for (const seat of seats) users.add(String(seat._id));
  if (users.size && deliver) await deliver([...users]);
  for (const game of games) {
    await BlitzMatch.updateOne({ _id: game._id, version: game.version }, { $set: { notifyPending: false } });
  }
  for (const seat of seats) {
    await BlitzSeat.updateOne({ _id: seat._id, version: seat.version }, { $set: { notifyPending: false } });
  }
  return [...users];
}
