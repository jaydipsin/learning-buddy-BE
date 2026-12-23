# Mock-test configuration, attempt and results

The backend now follows one test lifecycle for every supported course. The existing question inventory supplies the available options. The same generation, timing, answer storage and grading services handle quick practice, subject practice, previous-year practice, supported full papers and practice from a previous result.

## 1. Configuring a test

**Before:** The course used a fixed +4/-1 marking policy and a student had to select a year or subject. There was no way to ask for a short mixed practice or revisit only missed questions.

**Problem:** A future course with different marks or subject names could show incorrect availability and grading. A practice recommendation could also be misleading if there was insufficient learning history.

**Solution:** Use the course's configured `questionCount`, `testDuration`, `correctMarks` and `negativeMarks`. Existing courses without the new marking fields use +4/-1. Practice selection uses verified, deduplicated, currently eligible questions that match that policy. A quick test selects a mixed set without filters. The student can also pick years or subjects. The configuration still returns the existing inventory counts for clients that need them.

Mistake practice accepts a finished attempt belonging to the signed-in student and requested course, and intersects incorrect or unanswered review question IDs with the current eligible bank. Withdrawn, unavailable and duplicate items cannot inflate this pool. Recommendations are calculated from up to ten scored attempts in that course, with at least five answered questions in the suggested subject and available questions to practise.

**Example:** A Foundation course with 8 available questions, 240 seconds, +2/-0.5 marking and a four-question request produces a two-minute test worth 8 marks. Subject names such as Reading comprehension remain unchanged. NEET's Biology grouping includes Botany and Zoology; this alias is scoped to NEET.

The full-paper selection is independent of the general practice policy. The verified NEET 2020 E1 adapter specifies 180 questions, 10,800 seconds, +4/-1 and 720 maximum marks. Its complete original order and answer key remain checked. New authentic papers can add their own validation and duration/marking policy; the API exposes an opaque `benchmarkPaper` identifier and the paper's own marks and duration.

## 2. Preparing and starting an attempt

**Before:** Generation created an in-progress attempt immediately. Network retries could enqueue parallel jobs, and a restart could strand a running job or leave a generated attempt without a completed job record.

**Problem:** Students could lose exam time while the application was preparing a test. The browser might also lose track of the attempt after interruption.

**Solution:** The backend creates a durable generation job and claims it with a database lease. The same request UUID returns the original job during the seven-day terminal retention window. A user-row write serializes job creation and generation, which prevents parallel outstanding attempts. Generation stores the mock test, ready attempt and completed job in one replica-set transaction. The job worker runs on startup and every five seconds, reclaims interrupted jobs after their two-minute lease, and attempts recovery up to three times. Queued/running jobs have no TTL; terminal jobs expire after seven days. Old queued/running job TTL values are removed during recovery.

An attempt starts in `ready` with no deadline or question payload. The test records its selected mode, optional source attempt, and optional full-paper identifier so result history shows why the student started it. The Start endpoint transitions it once using MongoDB's server clock, and concurrent Start requests return the originally stored deadline. The student can discard a ready attempt with Complete, producing `abandoned` and no score.

**Example:** If preparing a five-minute test takes 15 seconds, the student still gets all five minutes after Start. Refreshing or restarting the application restores the same ready or in-progress attempt.

## 3. Answer changes, review marks and expiry

**Before:** Saving answers replaced the current answer without a revision. Review marks were unavailable in backend storage. Expired attempts were mostly finalized when a request reached the server.

**Problem:** An older network request could overwrite a newer choice. Closing the app could lose review marks or leave an overdue attempt unfinished.

**Solution:** Each saved answer carries its option index, review flag and revision. Requests can change an answer, clear it with `null`, and update review state. The answer write happens in a transaction with an ownership, running-status and database deadline check. It returns a receipt without the correct answer. An identical stale retry returns the existing receipt. A conflicting stale revision returns HTTP 409 so the client can reload. Previous clients without a revision remain accepted for compatibility, but they should migrate to revision-aware saves. The client restores confirmed answer state from the questions endpoint.

Manual completion and timeout run the same transaction-based finalization and grading service. The background worker finds expired persisted deadlines and also checks legacy in-progress attempts that had no stored deadline. Old attempts use their original start/creation time plus test duration. Completed attempts are idempotent and cannot be reopened or resubmitted to change the score.

**Example:** Saving B with revision 0 produces revision 1. Sending C with expected revision 1 produces revision 2. A delayed request to save B with revision 0 gets a 409. A retry of the confirmed C request returns revision 2.

## 4. Fixed test content and accurate results

**Before:** An attempt referenced mutable question bank records. Grading and review could disagree if a question or answer key changed after the student began.

**Solution:** New generation saves a private copy of the selected question content, options, correct keys, metadata, explanations and diagram references, along with the marks on each question slot. The attempt questions endpoint explicitly projects only the question and option text, keeping the key private. Saving and grading use that frozen copy. Results include course, correct/incorrect/unanswered counts, maximum/earned marks, accuracy among answered questions, subject/topic groups and question review. For new attempts, historical benchmark comparison requires the explicit supported full-paper identifier and the original paper's validated content and rules. Existing previously published scores and results are preserved. Legacy attempts without frozen content use the old fallback and can report unavailable detailed review when reliable grading is impossible.

**Example:** With +4/-1 marking, four correct, one incorrect and one unanswered question yields 15/24 marks. If the question bank's answer key is edited during the test, neither its frozen question content nor its score changes.

## API contract

All routes below require authentication. Configuration and generation require enrollment in the requested course. Jobs and attempts are scoped to their owner.

| Method and route under `/api/test` | Behavior |
| --- | --- |
| GET `/configuration?courseId=...` | Existing inventory and policy; optional `recommendation` and `mistakePractice` (null without a source). `sourceAttemptId` optionally identifies an owned finished attempt from this course. |
| POST `/generate-mock-test` | Accepts `courseId`, `mode` (`quick`, `subject`, `year`, `full`, `mistakes`), `requestId` UUID, optional question count and mode-specific filters. Legacy filters infer the mode. Returns job status with HTTP 202. |
| GET `/mock-test-jobs/active` | Own queued/running job or null. |
| GET `/mock-test-jobs/:jobId` and `/events` | Existing polling and SSE job status contract. |
| GET `/attempts/active` | Own ready/in-progress attempt or null, including status, duration, deadline and progress. |
| GET `/attempts/:attemptId/questions` | Test identity, course, duration, maximum marks, question count, uniform mark policy, status, server time, deadline, questions and answer receipts. Ready responses have null deadline and empty question/answer arrays. |
| POST `/attempts/:attemptId/start` | Idempotent start, returns the questions response. |
| PATCH `/submit-answer/:attemptId` | `testId`, `questionId`, `answer` (label/index/null), `markedForReview`, `expectedRevision`. Returns selected index, skipped/review flags and revision. Legacy `skipped: true` remains supported. |
| POST `/attempts/:attemptId/complete` | Final result status and submission time, or abandoned status for ready attempts. |
| GET `/attempts/:attemptId/result` | Existing detailed result/review with course and accuracy. Available only for finished scored attempts. |
| GET `/attempts/:attemptId/diagrams/:paper/:filename` | Private PNG access for an owned running or finished attempt, restricted to a referenced, verified snapshot image. |

The separate `maxPracticeQuestions` configuration field limits set size without changing the course-wide question count used to calculate proportional duration. Clients that omit a preset mode retain compatible topic and difficulty filtering. The historical E1 check now verifies the served question content and diagram references against the reviewed paper, as well as the original answer key and stored import IDs.

## Source files and checks

- `src/services/question-inventory.service.ts` derives actual availability, validates selected modes, and calculates recommendations/mistake practice.
- `src/services/mock-test.service.ts` owns job creation, generation, lifecycle and revision-aware answer writes.
- `src/services/attempt-result.service.ts` grades fixed question snapshots and publishes results.
- `src/models/course.model.ts`, `mock-test.model.ts`, `test-attempt.model.ts`, and `mock-test-generation-job.model.ts` store policies, fixed content, deadlines, revisions and job leases.
- `src/controllers/mock-test.controller.ts`, `src/routes/test.route.ts`, and `src/types/mock-test.interface.ts` define the HTTP contract. `src/workers/timer.worker.ts`, `src/app.ts` and `src/utils/db.ts` initialize recovery and indexes before serving. Indexes are created without dropping existing indexes.

Verification in this workstream: backend `npm run build`, 19/19 `npm test` tests and `git diff --check` passed. Unit tests exercise course rules, quick/mistake selection, original-paper eligibility, revisions, request identity, deadlines and frozen grading without connecting to MongoDB.

The primary agent additionally reported 67 passing HTTP integration checks using a separate scratch replica set containing copied NEET data and a synthetic Foundation course. This included real E1 ordering, generic +2/-0.5 scoring, ready/start/discard, ownership, job restart recovery, frozen keys after a live scratch edit, revision conflicts, resume, result accuracy, mistake selection and automatic timeout without incoming API calls. Further simultaneous generation, Start, autosave and Complete checks passed. Two conflicting saves at revision 0 produced exactly one success and one 409. No real local question database was written by this backend workstream.

## Remaining deployment considerations

- MongoDB must be a replica set for the transaction-based workflow. If outdated or conflicting indexes exist in an older environment, examine them before any explicit index migration.
- Snapshots preserve diagram references, while image files still live in the published media directory. Preserve these assets for historical reviews and back them up with the database.
- Verified single-answer question formats with supported flat options are the current release scope. Multiple-correct scoring, complex sub-questions and additional authentic full-paper registries require separate policy and renderer support.
- Test result review has a legacy fallback. A previously published legacy score cannot always be matched to its original question content.
- The main browser flow was exercised on a desktop and a 320px viewport using the scratch test account. The separate authenticated image route and changed-paper guard received build and regression checks; the new image route still needs a live withdrawal/review integration check. Database-clock reconciliation across multiple hosts is a follow-up.
