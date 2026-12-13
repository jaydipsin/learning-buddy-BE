# Learning Buddy backend completion plan

Build the NEET practice journey first. A student should be able to sign in, start a practice test from verified previous-year questions (PYQs), read its figures, resume it after closing the app, finish it, and see the correct score. The reviewed 2024 Q4 import gives you six real questions for this milestone. The saved import report records six inserts and one question held for review. [Import report](../normalized/neet-2024-8e548ac4ba22-pages-3.reviewed.import.json)

Use each numbered section as a milestone. Each checkbox can be a small pull request. Run the acceptance check before moving on. Milestones 1–5 deliver the first playable test. You can review more papers alongside that work.

## 1. Make the API reproducible

- [ ] Fix the build and start commands together. One concrete approach is to include the root `app.ts` and `src/**/*.ts` in TypeScript, use the backend folder as `rootDir`, and start `dist/app.js`. Keep relative ESM imports ending in `.js`. Check the media directory in both development and compiled layouts.
- [ ] Point Docker Compose at the Express command. It currently calls a Nest command and maps host port 5000 to container port 4000, while Express defaults to 5000. Align the port mapping, `PORT`, frontend API URL, and host/container MongoDB addresses. Keep the replica set for transactions.
- [ ] Add a database-readiness endpoint and a backend test command. Use a separate replica-set test database, a test mailbox or mail stub, and a fake mentor provider. Practice tests should run with zero AI calls.

**Done when** a fresh build starts using `npm start`, both local and Compose setups answer the readiness check, and a test can write and roll back a MongoDB transaction. The current source type-check passes, but its compilation scope excludes the server entry point. [Package scripts](package.json) · [TypeScript configuration](tsconfig.json) · [Compose](../docker-compose.yaml)

**First ticket.** Fix the compiled entry point and add `GET /health/ready`. With the development MongoDB replica set running, use these checks from PowerShell after making the change.

```powershell
cd C:\learning-buddy\learning-buddy-BE
npm run build
npm start
```

In a second terminal, run `Invoke-RestMethod http://localhost:5000/health/ready`. Expect HTTP 200 and a database-ready result. Run the same check against the Compose setup before closing the ticket.

## 2. Finish account, profile, and course access

- [ ] Test the existing register → email OTP → login → fetch profile → refresh → logout sequence. Cover expired and reused OTPs, password reset, and Google sign-in on the intended web and mobile origins. Use configured callback URLs and remove tokens from redirect query strings and credentials from logs.
- [ ] Set student privileges on the server for public registration and profile completion. Derive ownership from the authenticated account. Validate the selected course. Make failed writes roll back and release database sessions on every exit.
- [ ] Reconcile profile updates. Angular currently sends `PUT /api/user/profile`, while Express exposes `PATCH /api/profile`. Have the client use the supported route or add a compatibility alias backed by the same service. Preserve existing profile reads, public course discovery, and response shapes.

**Done when** a new student can select NEET, reopen the app, edit their profile, recover access, and log out. Tests prove one student cannot edit another account or grant themselves admin privileges. [Auth routes](src/routes/auth.route.ts) · [Profile routes](src/routes/user-profile.route.ts) · [Angular auth client](../learning-buddy-FE/src/app/core/services/auth.service.ts)

## 3. Make the question bank safe to serve

- [ ] Use `scraper.py` as the import path. In the NEET student selection query require the course, `sourceType: 'PYQ'`, `isVerified: true`, and reviewed or validated source provenance. Keep demo records out of the student pool. Audit older records before including them. Apply the same filter when counting availability.
- [ ] Serve the approved question figures at `/media/pyq/...`. The scraper also writes full review pages and source crops into the media tree. Limit student access to figure files referenced by published questions and keep review material private. Add a compatibility test for the stored `diagrams` array and the older `diagramRef` field.
- [ ] Derive available years, subjects, topics, and counts from eligible questions. Map Biology to the stored Biology, Botany, and Zoology categories as appropriate. The generator currently lists fixed years and Mathematics, and the importer assigns a default difficulty of medium. Expose difficulty distinctions once they have meaningful data.

**Done when** the six-question fixture is selectable, both of its figures load in the app, and a held question or a review-page image is inaccessible through student delivery. Track full-paper coverage by booklet, unique printed number, answer-key match, and missing figures. [Importer](../scraper.py) · [Question model](src/models/questions.model.ts) · [Media configuration](src/config/pyq-media.ts)

## 4. Connect generation, question loading, and resume

| API | Current state | Work to finish |
|---|---|---|
| `POST /api/test/generate-mock-test` | Registered | Keep the `202` job response. Validate filters, distinguish a short practice set from a full booklet, and calculate counts and maximum marks from the chosen set. |
| `GET /api/test/mock-test-jobs/:jobId` and `/events` | Registered | Preserve polling and streamed progress. A reconnect should find the same job and attempt. Recover or explicitly fail jobs interrupted by a server restart. |
| `GET /api/test/attempts/:attemptId/questions` | Called by Angular, missing in Express | Load the student's own attempt in its original question order. Return `attemptId`, `testId`, `title`, `status`, `remainingSeconds`, questions, and saved answers under `data`. Map question `text` to `prompt`. |
| `PATCH /api/test/submit-answer/:attemptId` | Registered | Retain ownership and membership checks. Validate the option or skip, enforce the deadline, and save one answer per question even through retries. Return the saved selection. Keep correctness and explanations private until submission. |
| `POST /api/test/attempts/:attemptId/complete` | Called by Angular, missing in Express | Implement the shared scoring operation in milestone 5. |

- [ ] Create the test, attempt, and timer consistently. Enforce the existing one-active-attempt policy under concurrent starts. Preserve question and grading versions so subsequent PYQ corrections do not change a student's running or completed test.
- [ ] For an original-paper mock, preserve booklet order and that paper's section and choice rules. For a drill, sample without duplicates and use its actual size. If a full booklet is incomplete, return a clear availability error and offer the supported practice size. Align the generator's displayed duration and count with the backend.

**Done when** the 2024 Physics fixture starts as a six-question practice set, a student saves two answers and resumes with both restored, and a second student has no access to the attempt or job. An original-paper request against the fixture reports insufficient coverage. [Test routes](src/routes/test.route.ts) · [Generation service](src/services/mock-test.service.ts) · [Angular attempt contract](../learning-buddy-FE/src/app/features/mock-test/mock-test.ts)

## 5. Finish scoring, expiry, and answer review

- [ ] Write one finalization service used by manual completion and timeout. Read the saved selections and the marking rules fixed at test creation. Store submitted time, elapsed seconds, earned and possible marks, and correct, incorrect, and unanswered counts. Repeated completion returns the original result.
- [ ] Enforce the server deadline on every attempt read and write. Align the model and timer worker on terminal states. The worker currently writes `expired` while the schema lists `in-progress`, `completed`, and `abandoned`. Recover overdue attempts after a restart even when a timer event was missed.
- [ ] Add an owner-only result and review read, for example `GET /api/test/attempts/:attemptId/result`. Show the selected answer, verified correct option, figure, and sourced explanation when available. Keep an absent explanation empty. Map question subject names to the subject IDs used in stored performance summaries.

**Done when** four correct, one wrong, and one unanswered on the six-question fixture returns **15/24** under its +4/−1 rules. Completing it twice returns 15/24 both times. Reload, timeout, and restart tests agree on the outcome. The Angular screen can reach the result after submission. [Attempt model](src/models/test-attempt.model.ts) · [Timer worker](src/workers/timer.worker.ts)

## 6. Build insights, streaks, and rankings from real activity

- [ ] Feed `GET /api/dashboard` from the student's attempts. Include the resumable attempt and its deadline, recent completed tests, accuracy, and subject performance. Preserve the dashboard's top-level response and empty-state arrays. Use an explicit unavailable value for metrics such as percentile when a comparison group is missing, and update the client type alongside it.
- [ ] Start recommendations with a simple, testable rule. For example, after enough attempts on a tagged topic, recommend a drill on the weakest supported topic and include the number of answers behind the recommendation. A `General` topic cannot support a specific diagnosis.
- [ ] Keep the existing numeric `streak` field in the profile response. A proposed first rule is one completed practice or mock per student-local calendar day. Record the qualifying date only once. Test repeated completions, midnight, missed days, and the longest streak. Agree on a timezone rule before publishing the numbers.
- [ ] Define the ranking cohort and tie rule before calculating leaderboard positions. The repository roadmap puts global and friends competition in Blitz. For core exam performance, compare students on the same scored paper and rules. Label any rank with its cohort.

**Done when** a fresh account sees honest empty widgets, the fixture produces a real dashboard entry, and finishing it twice adds one result and one streak day. Two equal scores produce the documented tie behavior. [Dashboard service](src/services/dashboard.service.ts) · [Dashboard contract](../learning-buddy-FE/src/app/features/dashboard/interface.ts) · [Product roadmap](../README.md)

## 7. Finish the mentor within the free API budget

- [ ] Keep the existing mentor endpoint and streaming client compatible. Validate message length, bound history and output, and add per-student usage limits. Configure the Groq model and initialize the provider only when chat is used so a missing key cannot block exam practice.
- [ ] Deliver clean response text to the current client. It appends chunks directly, while the server also writes keep-alive text. Stop timers and upstream requests when the student disconnects. Use only the student's own relevant history, and persist one exchange per successful request. Document the existing session expiry and what a returning student can retrieve.

**Done when** a fake provider streams a reply, the next turn gets the intended context, a disconnect cleans up, and a quota error gives a retryable message. The student can still generate, finish, and review a test during a provider outage. [Mentor controller](src/controllers/ai.controller.ts) · [Chat persistence](src/services/chat.service.ts) · [Angular stream reader](../learning-buddy-FE/src/app/features/chat/service/chat.service.ts)

## 8. Release and operate the backend

- [ ] Run build, integration, and scraper tests in CI. Cover a fresh account, two distinct students, the six-question scoring example, simultaneous requests, a withdrawn question, a broken figure, and an unavailable AI provider.
- [ ] Verify one browser and one Capacitor device against staging. Check credentialed requests, refresh cookies, allowed origins, streaming, resume after backgrounding, and figure URLs. Log request IDs and job failures with credentials, student messages, and source scans excluded.
- [ ] Back up and restore MongoDB **and** the published figure files into a separate environment. After a restore, open a saved test and its diagram. Before advertising a full NEET paper, independently check its complete booklet, answer key, section rules, and figure inventory.

**Core release check** One student can register, verify, choose NEET, practice, resume, submit, review mistakes, see progress, and ask the mentor. Another student sees only their own information. Run this journey again after a process restart.

## After the core release

Build personalized practice after topic-level evidence is available. For Blitz, start with matchmaking, a server-timed room, and identical verified questions for both players. Add reconnect and timeout handling, persist a single match result, and use it for global standings. Add friend requests and friends standings once the shared match works. Test with two players and a disconnect before publishing rankings. [Blitz scope](../README.md#blitz-mode--multiplayer-quiz-battles-planned)
