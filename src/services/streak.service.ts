import type { ClientSession } from "mongoose";
import User from "../models/user.model.js";

const dayMs = 86_400_000;
// India has a fixed UTC+05:30 offset. Store calendar days as integers so
// midnight and consecutive days are independent of the server's timezone.
const offsetMs = 330 * 60_000;
export const studyDay = (time: number) => Math.floor((time + offsetMs) / dayMs);

interface StreakFields {
  streak?: number;
  lastStudyDay?: number;
  recentStudyDays?: number[];
  longestStreak?: number;
}

function recentDays(user: StreakFields, today: number) {
  const last = user.lastStudyDay;
  if (last == null) return [];
  // Older records can only tell us about their most recent consecutive run.
  const days = user.recentStudyDays ?? Array.from(
    { length: Math.min(user.streak ?? 0, 7) }, (_, index) => last - index,
  );
  return days.filter(day => day > today - 7 && day <= today);
}

export function nextStudyDay(user: StreakFields, time: number) {
  const day = studyDay(time);
  if (user.lastStudyDay != null && day <= user.lastStudyDay) return null;
  const streak = user.lastStudyDay === day - 1 ? (user.streak ?? 0) + 1 : 1;
  return {
    lastStudyDay: day,
    recentStudyDays: [day, ...recentDays(user, day)],
    streak,
    longestStreak: Math.max(user.longestStreak ?? 0, streak),
  };
}

export function studyStreak(user: StreakFields, now = Date.now()) {
  const today = studyDay(now);
  const last = user.lastStudyDay;
  const count = last == null ? 0 : user.streak ?? 0;
  const broken = last != null && today - last > 1;
  return {
    days: broken ? 0 : count,
    best: Math.max(count, user.longestStreak ?? 0),
    today,
    lastDay: last ?? null,
    recentStudyDays: recentDays(user, today),
    brokenDays: broken ? count : 0,
    resetsInMs: (today + 1) * dayMs - offsetMs - now,
  };
}

// Called inside the same transaction that publishes the finished activity.
// Concurrent writers conflict on the user document and MongoDB retries the transaction.
export async function recordStudyDay(userId: string, time: number, session: ClientSession) {
  const user = await User.findById(userId).select("streak lastStudyDay recentStudyDays longestStreak").session(session).lean();
  if (!user) return;
  const next = nextStudyDay(user, time);
  if (next) await User.updateOne({ _id: userId }, { $set: next }, { session });
}
