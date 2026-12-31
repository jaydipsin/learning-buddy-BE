import { randomInt } from "node:crypto";

interface Score {
  correct: number;
  durationSeconds: number;
  questionCount?: number;
}

interface WaitingPlayer {
  joinedAt: number;
  matchPoints?: number;
}

export function matchPoints(games: Score[]) {
  if (!games.length) return 5;
  // Historical games used 12 seconds per question. New games freeze ten
  // questions regardless of the configured global battle duration.
  const total = games.reduce((sum, game) => sum + game.correct * 10 /
    (game.questionCount ?? game.durationSeconds / 12), 0);
  return Math.round(100 * total / games.length) / 100;
}

// The caller supplies one course and duration, oldest first. A student with
// no compatible opponent must not prevent other students from playing.
export function selectPair<T extends WaitingPlayer>(
  waiting: T[], now: number, pick: (count: number) => number = randomInt,
): [T, T] | undefined {
  for (let i = 0; i < waiting.length - 1; i++) {
    const first = waiting[i];
    const range = Math.min(3, 1 + Math.floor(Math.max(0, now - first.joinedAt) / 10_000));
    // Compare hundredths so a decimal exactly on the boundary stays eligible.
    const points = Math.round((first.matchPoints ?? 5) * 100);
    const opponents = waiting.slice(i + 1).filter(other =>
      Math.abs(points - Math.round((other.matchPoints ?? 5) * 100)) <= range * 100);
    if (opponents.length) return [first, opponents[pick(opponents.length)]];
  }
}
