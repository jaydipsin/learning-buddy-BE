import type { Group, Result } from "./attempt-result.service.js";
import { percent } from "./attempt-result.service.js";

export function studyInsights(results: Result[]) {
  const groups = new Map<string, { topic: string; subject: string; correct: number; attempted: number; level: string }>();
  function add(row: Group, level: string) {
    const name = row.topic || row.subject;
    const key = JSON.stringify([row.subject, level, name]);
    const entry = groups.get(key) ?? { topic: name, subject: row.subject, level, correct: 0, attempted: 0 };
    entry.correct += row.correct;
    entry.attempted += row.correct + row.incorrect;
    groups.set(key, entry);
  }
  for (const result of results) {
    result.subjects.forEach(row => add(row, "subject"));
    result.topics.forEach(row => add(row, "topic"));
  }
  // A broad subject signal remains useful when the importer has no reliable topic tags.
  const qualified = [...groups.values()].filter(row => row.attempted >= 5)
    .map(row => ({ ...row, score: percent(row.correct, row.attempted) }));
  const top = (rows: typeof qualified, direction: number) => rows
    .filter(row => row.level === "topic" || !rows.some(other => other.subject === row.subject && other.level === "topic"))
    .sort((a, b) => direction * (a.score - b.score) || b.attempted - a.attempted || a.topic.localeCompare(b.topic))
    .slice(0, 3);
  return { strengths: top(qualified.filter(r => r.score >= 75), -1), weak: top(qualified.filter(r => r.score <= 60), 1) };
}

export const profileWindow = 10;

export function studyAdvice(result: Result, profile: ReturnType<typeof studyInsights>) {
  const focus = profile.weak[0];
  if (focus) return "Review a missed " + focus.topic + " question, then try another " + focus.subject + " drill.";
  if (result.incorrect) return "Review a missed question and explain why the correct option fits before your next test.";
  if (result.unanswered) return "Revisit a question you left unanswered and try it again before reading the key.";
  return "Try another timed paper to see whether you can repeat this performance.";
}
