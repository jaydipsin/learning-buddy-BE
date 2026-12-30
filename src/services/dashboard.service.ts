import TestAttempt from "../models/test-attempt.model.js";
import { MockTest } from "../models/mock-test.model.js";
import User from "../models/user.model.js";
import Subject from "../models/subject.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ensureResult, percent, type Result } from "./attempt-result.service.js";
import { getActiveAttemptService } from "./mock-test.service.js";
import { profileWindow, studyAdvice, studyInsights } from "./study-insights.js";
import { blitzActivity } from "./blitz.service.js";

export async function getDashboardDataService(userId: string) {
  const user = await User.findById(userId).select("userName airRank activeCourse course role").lean();
  if (!user) throw new ApiError("User not found", 404);
  const activeAttempt = await getActiveAttemptService(userId);
  const finished = { userId, status: { $in: ["completed", "expired"] }, submittedAt: { $ne: null } };
  const recent = await TestAttempt.find(finished).sort({ submittedAt: -1, _id: -1 })
    .limit(profileWindow).lean();
  // Older prototype submissions had saved answers but no result. Recover their
  // score on first use and keep any legacy score that was already published.
  for (const [i, row] of recent.entries()) {
    if (!row.result && row.score == null) recent[i] = await ensureResult(String(row._id), userId) ?? row;
  }
  const last = recent[0];
  const result: Result | undefined = last?.result;
  const tests = await MockTest.find({ _id: { $in: recent.map(r => r.testId) } })
    .select("title sourceType course totalMarks duration").lean();
  const byId = new Map(tests.map(t => [String(t._id), t]));
  const test = byId.get(String(last?.testId));
  const courseId = String(user.activeCourse ?? result?.courseId ?? test?.course ?? "");
  const cohort = { ...finished, "result.courseId": courseId };
  const blitzCourse = user.activeCourse ?? user.course[0];
  const [blitz, window, ranked, attempts, subjectDocs] = await Promise.all([
    user.role === "student" && blitzCourse && user.course.some(id => id.equals(blitzCourse))
      ? blitzActivity(userId, String(blitzCourse)) : null,
    TestAttempt.find(cohort).sort({ submittedAt: -1, _id: -1 }).limit(profileWindow)
      .select("result coachNote coachStatus").lean(),
    TestAttempt.findOne({ ...cohort, "result.benchmark.year": { $exists: true } })
      .sort({ submittedAt: -1, _id: -1 }).select("submittedAt result.benchmark result.title result.marks").lean(),
    last ? TestAttempt.countDocuments({ ...finished, testId: last.testId }) : 0,
    test ? Subject.find({ courseId: test.course }).select("name").lean() : [],
  ]);
  const profile = studyInsights(window.map(a => a.result));
  const latest = window[0];
  const focus = profile.weak[0];
  const whatToDoNext: { action: string; details: string; tag: string; attemptId?: string; subject?: string }[] = [];
  if (latest && latest.result.incorrect + latest.result.unanswered > 0) {
    whatToDoNext.push({ action: "Review missed questions", details: latest.result.incorrect + " incorrect and " +
      latest.result.unanswered + " unanswered on your latest scored test in this course.", tag: "Review questions", attemptId: String(latest._id) });
  }
  if (focus) whatToDoNext.push({ action: "Practise " + focus.subject, details: focus.correct + " correct out of " +
    focus.attempted + " attempted in " + focus.topic + ".", tag: "Set up a drill", subject: focus.subject });

  const subjectIds = new Map(subjectDocs.map(s => [s.name.toLowerCase(), String(s._id)] as const));
  const legacySubjectNames = new Map(subjectDocs.map(s => [String(s._id), s.name] as const));
  const legacyCorrect = last?.answers.filter(a => !a.isSkipped && a.isCorrect === true).length ?? 0;
  const legacyIncorrect = last?.answers.filter(a => !a.isSkipped && a.isCorrect === false).length ?? 0;
  const correct = result?.correct ?? legacyCorrect, incorrect = result?.incorrect ?? legacyIncorrect;
  const total = last?.questions.length ?? 0;
  return {
    userName: user.userName, activeAttempt, blitz, airRank: user.airRank ?? null,
    comparison: ranked ? { ...ranked.result.benchmark, attemptId: String(ranked._id), date: ranked.submittedAt,
      title: ranked.result.title, marks: ranked.result.marks } : null,
    coach: latest ? { source: latest.coachStatus === "ready" ? "groq" : "study-rules",
      note: latest.coachNote || studyAdvice(latest.result, profile) } : null,
    strengthAreas: profile.strengths, needsImprovementAreas: profile.weak, whatToDoNext,
    recommendations: { weakTopics: [], nextSteps: [], suggestedResources: [] },
    lastMockTestDetails: last ? {
      attemptId: String(last._id), date: last.submittedAt, mockRank: null, reviewAvailable: !!result,
      scoreDetails: { score: last.score ?? null, marksObtained: result?.marks ??
        (last.score != null && test ? last.score * test.totalMarks / 100 : null),
        totalMarks: result?.maximum ?? test?.totalMarks ?? null, percentile: null },
      questionAnalysis: { totalQuestions: total, correctAnswers: correct, wrongAnswers: incorrect,
        unanswered: result?.unanswered ?? Math.max(0, total - correct - incorrect), accuracy: percent(correct, correct + incorrect) },
      attemptDetails: { attempts, timeTaken: last.timeTaken ?? null, timeLimit: result?.duration ?? test?.duration ?? null },
      subjectWisePerformance: result ? result.subjects.map(s => ({ subjectId: subjectIds.get(s.subject.toLowerCase()) ?? null,
        subjectName: s.subject, marksObtained: s.marks, totalMarks: s.maximum, score: percent(s.marks, s.maximum),
        correct: s.correct, attempted: s.correct + s.incorrect })) : last.subjectWisePerformance.map(s => ({
        subjectId: String(s.subject), subjectName: legacySubjectNames.get(String(s.subject)) ?? "Subject",
        score: s.score, timeTaken: s.timeTaken, averageTimePerQuestion: s.attempted ? s.timeTaken / s.attempted : null })),
    } : null,
    recentMockTests: recent.map(a => {
      const test = byId.get(String(a.testId));
      return { _id: String(a._id), date: a.submittedAt, status: a.status, score: a.score ?? null, percentile: null,
        reviewAvailable: !!a.result, courseId: a.result?.courseId ?? String(test?.course ?? ""),
        mockTestType: a.result?.format ?? test?.sourceType ?? "Mock", mockTestLabel: a.result?.title ?? test?.title ?? "Mock test" };
    }),
  };
}
