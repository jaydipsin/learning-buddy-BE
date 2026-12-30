import type { BlitzFinal, BlitzGame, BlitzStats } from "../models/blitz-match.model.js";
import { ApiError } from "../utils/ApiError.js";

function positiveInteger(key: string, fallback: number) {
  const value = Number(process.env[key] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0 || !Number.isSafeInteger(value * 1000)) {
    throw new Error(key + " must be a positive integer");
  }
  return value;
}

export const blitzRules = Object.freeze({
  questionCount: 10,
  countdownMs: 3000,
  durationSeconds: positiveInteger("BLITZ_DURATION_SECONDS", 120),
  graceMs: positiveInteger("BLITZ_RECONNECT_GRACE_MS", 15000),
});

export interface BlitzState {
  phase: "idle" | "waiting" | "countdown" | "playing" | "pending" | "finished" | "canceled" | "abandoned";
  serverTime: number;
  courseId?: string;
  matchPoints?: number;
  opponentMatchPoints?: number;
  durationSeconds?: number;
  matchId?: string;
  deadline?: number;
  startsAt?: number;
  endsAt?: number;
  roundIndex?: number;
  questionCount?: number;
  question?: { prompt: string; options: string[] };
  progress?: number;
  opponentProgress?: number;
  myName?: string;
  opponentName?: string;
  myAvatar?: string;
  opponentAvatar?: string;
  result?: {
    outcome: "win" | "loss" | "draw" | "no-contest";
    reason: string;
    me: BlitzStats;
    opponent?: BlitzStats;
    review?: Array<{ prompt: string; options: string[]; explanation?: string; correctOption: number; selectedOption: number | null }>;
  };
  version?: number;
}

export const forfeitReason = "A player left during play and forfeited the match.";

function playerStats(game: BlitzGame, index: number): BlitzStats {
  const player = game.players[index];
  return {
    correct: game.answers.filter(answer => answer.player === index && answer.correct).length,
    attempted: player.progress,
    completionMs: player.completedAt == null ? null : player.completedAt - game.startsAt,
    status: player.status,
  };
}

function finish(game: BlitzGame, forfeitingPlayer?: number) {
  const stats = [playerStats(game, 0), playerStats(game, 1)];
  const [a, b] = stats;
  const final: BlitzFinal = {
    stats, winner: game.winner ?? null, noContest: false, reason: "", reviewCount: game.questions.length,
  };
  if (forfeitingPlayer != null) {
    final.winner ??= 1 - forfeitingPlayer;
    final.forfeit = true;
    final.reason = forfeitReason;
    // A forfeit must not reveal questions neither player has seen.
    final.reviewCount = Math.min(game.questions.length, Math.max(a.attempted, b.attempted) + 1);
  } else if (a.correct !== b.correct) {
    final.winner ??= a.correct > b.correct ? 0 : 1;
    final.reason = "The winner answered more questions correctly.";
  } else if (a.completionMs !== b.completionMs) {
    final.winner ??= a.completionMs < b.completionMs ? 0 : 1;
    final.reason = "Correct counts were equal. The winner finished faster.";
  } else {
    final.reason = "Both players had the same score and completion time.";
  }
  if (final.winner != null) game.winner = final.winner;
  game.final = final;
  game.phase = "finished";
  delete game.deadline;
}

function evaluate(game: BlitzGame, now: number) {
  const completed = game.players.findIndex(player => player.status === "finished");
  if (completed < 0) return;
  const opponent = game.players[1 - completed];
  if (opponent.status === "finished") {
    finish(game);
    return;
  }
  if (game.winner != null) return;
  const score = playerStats(game, completed).correct;
  const maximum = playerStats(game, 1 - completed).correct + game.questions.length - opponent.progress;
  const finishedAt = game.players[completed].completedAt;
  // Two final submissions can share the exact server millisecond. Preserve
  // that draw until the clock advances if the other player is on question ten.
  if (score > maximum || (score === maximum && (now > finishedAt || opponent.progress < game.questions.length - 1))) {
    game.winner = completed;
    game.phase = "decided";
  } else if (score === maximum) {
    game.deadline = Math.min(game.deadline, finishedAt + 1);
  }
}

function forfeit(game: BlitzGame, player: number, now: number) {
  const loser = game.players[player];
  loser.status = "forfeited";
  loser.completedAt = now;
  finish(game, player);
}

// The persisted deadline is a worker wake-up time. Only the original start
// and end timestamps are exposed to clients, even when grace expires earlier.
export function advanceBlitz(game: BlitzGame, now: number): boolean {
  if (game.deadline == null) return false;
  if (game.rulesVersion !== 2) {
    // A v1 live game cannot resume with independent, ten-question progression.
    game.phase = "canceled";
    delete game.deadline;
    return true;
  }
  if (now < game.deadline) return false;
  if (game.phase === "countdown") {
    game.phase = "active";
    for (const player of game.players) player.status = "playing";
  }
  if (game.phase !== "active" && game.phase !== "decided") return false;
  game.deadline = game.endsAt;
  for (const [i, player] of game.players.entries()) {
    if (player.status !== "playing" || player.disconnectedAt == null) continue;
    const expiresAt = player.disconnectedAt + game.graceMs;
    if (expiresAt < game.endsAt && now >= expiresAt) {
      const peer = game.players[1 - i];
      if (game.winner == null && peer.status === "forfeited") {
        game.phase = "abandoned";
        delete game.deadline;
        return true;
      }
      if (game.winner == null && peer.status === "playing" && peer.disconnectedAt != null) {
        // The other player may still return during their own grace period.
        player.status = "forfeited";
        player.completedAt = expiresAt;
        continue;
      }
      forfeit(game, i, expiresAt);
      return true;
    }
    game.deadline = Math.min(game.deadline, expiresAt);
  }
  if (now >= game.endsAt) {
    const forfeited = game.players.findIndex(player => player.status === "forfeited");
    if (forfeited >= 0) {
      finish(game, forfeited);
      return true;
    }
    for (const player of game.players) {
      if (player.status === "playing") {
        player.status = "timed-out";
        player.completedAt = game.endsAt;
      }
    }
    finish(game);
  } else {
    evaluate(game, now);
  }
  return true;
}

export function setConnected(game: BlitzGame, player: number, connected: boolean, now: number): boolean {
  const advanced = advanceBlitz(game, now);
  if (game.deadline == null) return advanced;
  const member = game.players[player];
  if (member.status === "forfeited") return advanced;
  if (connected === (member.disconnectedAt == null)) return advanced;
  if (connected) delete member.disconnectedAt;
  else member.disconnectedAt = now;
  if (member.status === "playing") {
    if (connected && game.players[1 - player].status === "forfeited") {
      finish(game, 1 - player);
      return true;
    }
    // A reconnect removes the old grace wake-up without extending the battle.
    game.deadline = game.endsAt;
    for (const peer of game.players) {
      if (peer.status === "playing" && peer.disconnectedAt != null) {
        game.deadline = Math.min(game.deadline, peer.disconnectedAt + game.graceMs);
      }
    }
    evaluate(game, now);
  }
  return true;
}

export function answerBlitz(game: BlitzGame, player: number, roundIndex: number, optionIndex: number, requestId: string, now: number) {
  advanceBlitz(game, now);
  const member = game.players?.[player];
  if (member?.status !== "playing" || member.disconnectedAt != null || now < game.startsAt ||
    now >= game.endsAt || roundIndex !== member.progress || !game.questions[roundIndex]) {
    throw new ApiError("This question is not open", 409);
  }
  const question = game.questions[roundIndex];
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= question.options.length) {
    throw new ApiError("Invalid answer option", 400);
  }
  if (game.answers.some(answer => answer.player === player &&
    (answer.roundIndex === roundIndex || answer.requestId === requestId))) {
    throw new ApiError("This answer is already recorded", 409);
  }
  game.answers.push({ player, roundIndex, requestId, optionIndex, correct: optionIndex === question.correctOption, acceptedAt: now });
  member.progress++;
  if (member.progress === game.questions.length) {
    member.completedAt = now;
    member.status = "finished";
  }
  evaluate(game, now);
}

export function leaveBlitz(game: BlitzGame, player: number, now: number, intent: "cancel" | "forfeit"): boolean {
  const advanced = advanceBlitz(game, now);
  if (game.deadline == null) return advanced;
  if (intent === "cancel" && game.phase === "countdown") {
    game.phase = "canceled";
    delete game.deadline;
  } else if (intent === "forfeit" && game.players[player].status === "playing") {
    forfeit(game, player, now);
  } else {
    throw new ApiError("This action is unavailable at this stage of the battle", 409);
  }
  return true;
}

export function playerIndex(game: BlitzGame, userId: string): number {
  const player = game.participantIds.findIndex(id => String(id) === userId);
  if (player < 0) throw new ApiError("Blitz match not found", 404);
  return player;
}

function savedStats(stats: BlitzStats): BlitzStats {
  if (stats.status) return stats;
  // Historical results preserve the original time metric without inventing a finish time.
  return { ...stats, completionMs: null, status: "legacy" };
}

export function projectBlitz(game: BlitzGame, userId: string, serverTime: number): BlitzState {
  const player = playerIndex(game, userId);
  const other = 1 - player;
  const state: BlitzState = {
    phase: "playing", serverTime, version: game.version, courseId: String(game.courseId),
    durationSeconds: game.durationSeconds, matchId: String(game._id), questionCount: game.questions.length,
    myName: game.names[player], opponentName: game.names[other],
    myAvatar: game.avatars?.[player], opponentAvatar: game.avatars?.[other],
    startsAt: game.startsAt, endsAt: game.endsAt,
  };
  if (game.phase === "canceled" || game.phase === "abandoned") {
    state.phase = game.phase;
    return state;
  }
  if (game.phase === "finished") {
    const { stats, winner, reason, noContest, reviewCount } = game.final;
    state.phase = "finished";
    state.result = { outcome: noContest ? "no-contest" : winner === null ? "draw" : winner === player ? "win" : "loss",
      reason, me: savedStats(stats[player]), opponent: savedStats(stats[other]),
      review: game.questions.slice(0, reviewCount).map(({ prompt, options, correctOption, explanation }, i) => ({
        prompt, options: [...options], correctOption, explanation,
        selectedOption: game.answers.find(answer => answer.player === player && answer.roundIndex === i)?.optionIndex ?? null,
      })) };
    return state;
  }
  const member = game.players[player];
  state.deadline = game.phase === "countdown" ? game.startsAt : game.endsAt;
  state.progress = member.progress;
  if (game.winner === player) {
    state.phase = "finished";
    state.result = { outcome: "win", reason: "Your victory is secured.", me: playerStats(game, player) };
    return state;
  }
  state.opponentProgress = game.players[other].progress;
  if (game.phase === "countdown") {
    state.phase = "countdown";
    state.matchPoints = game.matchPoints?.[player];
    state.opponentMatchPoints = game.matchPoints?.[other];
  } else if (member.status === "finished" || member.status === "forfeited") state.phase = "pending";
  else {
    const { prompt, options } = game.questions[member.progress];
    state.roundIndex = member.progress;
    state.question = { prompt, options: [...options] };
  }
  return state;
}
