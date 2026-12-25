# Mock test milestone 1 — Question bank inventory

This document records the first inventory milestone. See [MOCK_TEST_FIXES.md](MOCK_TEST_FIXES.md) for the subsequent course-specific policy, practice modes and lifecycle changes.

## What was wrong before?

The mock-test configuration screen had fixed years, subjects, question counts and timing. The backend picked questions directly from MongoDB without checking that every question was verified or came from a real paper. It could also promise a larger test than the question bank could supply.

For example, if a student asked for 30 questions from a year with 18 usable questions, generation could finish successfully with only 18. The student would not receive the test they configured.

## What changed?

### 1. One inventory for each course

**Before:** There was no central record of how many questions were available. Import reports were historical files, so they could not tell the application what was usable today.

**Fix:** `src/services/question-inventory.service.ts` reads the actual `questions` collection and calculates counts by course, year, subject, topic, difficulty and source paper. `src/models/question-inventory.model.ts` stores the resulting snapshot in MongoDB's `questioninventories` collection, with one document per course, keyed by the course ObjectId.

Each snapshot stores the API data under `data`, the total number of unverified questions under `unverifiedQuestions`, and its refresh time under `updatedAt`. The snapshot contains metadata and counts only. It never includes question text, answer options or correct answers.

| Count | Meaning |
|---|---|
| `totalQuestions` | All distinct question records in the scope, including older or unusable records. |
| `verifiedQuestions` | Records explicitly marked `isVerified: true`. |
| `unverifiedQuestions` | Total minus verified, stored in the course snapshot. |
| `availableQuestions` | Verified records that pass the actual generation eligibility checks. |

Repeated canonical import IDs count once, choosing the latest record. If two conflicting records have the same timestamp, the unverified one wins. Biology includes Botany and Zoology where those names exist in the source data, so Biology selection and its displayed count agree. Topic counts are scoped to their subject. Categories such as years and subjects are separate views of the same bank and must not be added together.

### 2. Verification and availability are different

**Before:** A demo question or an old imported question without usable answer evidence could enter a real test because generation did not check its provenance.

**Fix:** The same eligibility function is used by the inventory and test generator. A question must be explicitly verified, from a PYQ, and have a canonical import ID, source PDF, page, printed question number, paper/content hashes and recorded answer evidence. Manual answers need an explicit review. Withdrawn records are excluded. Questions must have four distinct, nonempty options labelled A–D, exactly one correct option, and +4/−1 marking. Standard questions, matching questions with one selectable combination and flat passage questions with passage text are supported. Multiple-answer questions, nested subquestions and missing required diagrams are excluded.

The diagram reference must match the published media route and resolve to a file in the backend's `public/pyq` directory. This is checked when rebuilding or selecting questions. If a diagram file is temporarily missing, the question remains in the total and verified counts but is excluded from available counts until restored.

**Example:** The local database audit found 356 verified NEET question records, 22 of which reference diagrams. With the diagram files missing, those questions would be unavailable for tests. The workspace owner restored the 22 diagram files from the reviewed normalized manifests and matching source PDFs, without editing the question content.

### 3. Inventory updates automatically

**Before:** The Python scraper writes to MongoDB directly, so any inventory maintained only through Mongoose model hooks would miss scraper changes.

**Fix:** We use reconciliation from the question bank. The server triggers a rebuild on startup and every 60 seconds while running. Every authenticated configuration request also rebuilds its requested course from the current records before returning the response. If the server was offline during an import or a question was withdrawn, the next configuration request sees that change. A MongoDB replica-set transaction reads a consistent question-bank snapshot and atomically writes the derived inventory document. A failed rebuild returns an error to the configuration caller rather than presenting old counts as current.

No destructive migration is needed. Rebuilding updates inventory documents only. It does not insert, modify or delete question-bank records. If the server is offline, the stored inventory may be stale until startup, a configuration request or a manual rebuild.

### 4. Full paper coverage and historical benchmark eligibility

**Before:** The application knew about a special E1 benchmark but had no database-derived overview of paper coverage.

**Fix:** A paper is grouped by year, source paper hash and booklet. The inventory reads consistent `normalization.expectedQuestions` metadata when present. The existing E1 benchmark registry also establishes its expected count of 180. Unknown or conflicting expected counts are reported as `null`. The scraper now persists the expected count for future imports. The workspace owner also backfilled this field for the 356 audited local NEET records using the matching reviewed source manifests, without changing questions or answers.

A paper has `complete: true` only when its available questions cover every printed number from 1 through its expected count, once each. Complete coverage alone does not make a paper a selectable historical benchmark. The existing E1 fingerprint and official answer-key check must also pass before `benchmarkPaper` is `"neet-2020-e1"` and `durationSeconds` is 10800. Other papers can report complete coverage but will have a null benchmark and null full-paper duration until their exam rules are supported.

The prior read-only local inventory audit established these source counts. They are examples for verification, never hardcoded inventory values.

| Paper | Question records | Expected questions |
|---|---:|---:|
| NEET 2020 E1 | 180 | 180 |
| NEET 2022 R6 | 117 | 200 |
| NEET 2024 Q4 | 59 | 200 |

### 5. Configuration and generation now agree

**Before:** The generator sampled a fixed number of questions per year and silently returned fewer when one year did not have its assigned quota. Adaptive difficulty was accepted even though there was no adaptive algorithm. Course enrollment was not verified.

**Fix:** Before creating a generation job, the backend validates the enrolled course and configuration against the live bank. When the asynchronous job runs, it repeats selection inside the transaction that stores the test and attempt. This checks the database at the point of selection, rather than trusting the displayed inventory from an earlier request. A later change to a question already used in an attempt is a separate question-versioning milestone.

Year practice and subject practice are separate modes. Practice samples from the combined selected pool without replacement. It must return exactly the requested count or fail with a clear explanation. The default practice size is the course's configured count capped at 180. If `questionCount` is omitted, the generator uses that default. Adaptive difficulty is rejected. Easy, medium and hard can be used as filters for eligible records.

Practice duration is calculated as `ceil(defaultDurationSeconds * questionCount / defaultQuestionCount)`. The full benchmark preserves its original 180 questions, order and 10,800-second duration. Marking is +4 for a correct answer and −1 for an incorrect answer. Maximum marks are `questionCount * correctMarks`.

## API for the frontend

`GET /api/test/configuration?courseId=<course ObjectId>`

Requires a valid access token and enrollment in the specified course. A missing/malformed course ID returns 400, an unenrolled course returns 403, and a missing enrolled course returns 404. Successful responses set `Cache-Control: no-store` and have this structure (illustrative counts for a small question bank):

```json
{
  "success": true,
  "data": {
    "courseId": "0123456789abcdef01234567",
    "courseName": "NEET",
    "updatedAt": "2026-12-21T00:00:00.000Z",
    "totalQuestions": 20,
    "verifiedQuestions": 19,
    "availableQuestions": 18,
    "defaultQuestionCount": 180,
    "defaultDurationSeconds": 10800,
    "correctMarks": 4,
    "negativeMarks": 1,
    "years": [{ "year": 2024, "totalQuestions": 20, "verifiedQuestions": 19, "availableQuestions": 18 }],
    "subjects": [{ "name": "Physics", "totalQuestions": 20, "verifiedQuestions": 19, "availableQuestions": 18,
      "topics": [{ "name": "Motion", "totalQuestions": 20, "verifiedQuestions": 19, "availableQuestions": 18 }] }],
    "difficulties": [
      { "difficulty": "easy", "totalQuestions": 0, "verifiedQuestions": 0, "availableQuestions": 0 },
      { "difficulty": "medium", "totalQuestions": 20, "verifiedQuestions": 19, "availableQuestions": 18 },
      { "difficulty": "hard", "totalQuestions": 0, "verifiedQuestions": 0, "availableQuestions": 0 }
    ],
    "papers": [{ "id": "opaque-paper-id", "year": 2024, "bookletCode": "Q4", "label": "NEET 2024 · Q4",
      "totalQuestions": 20, "verifiedQuestions": 19, "availableQuestions": 18, "expectedQuestions": 200,
      "complete": false, "benchmarkPaper": null, "durationSeconds": null, "subjects": ["Physics"] }]
  }
}
```

In the configuration screen, show enabled choices using their `availableQuestions`. Empty choices may be hidden or disabled. For the existing year or subject modes, sum only the counts within the selected dimension and let the student choose 1 through the smaller of that total and `defaultQuestionCount`. When adding an additional difficulty/topic filter, independent aggregate counts do not give the exact intersections. Generation validates the actual combined filters.

`POST /api/test/generate-mock-test` accepts an optional integer `questionCount`. For example:

```json
{"courseId":"0123456789abcdef01234567","pyqYears":[2024],"questionCount":15,"isPublic":false}
```

This gives 15 questions, 900 seconds and a maximum of 60 marks in the example course. A subject practice request uses `subject: ["Physics"]` in place of `pyqYears`. A full paper request uses `benchmarkPaper: "neet-2020-e1"`, with no incompatible filters. It must be offered only when the API advertises that benchmark. If the student requests 30 questions from the example bank, the backend returns 422 with the available count before queuing a job. A bank change after enqueue can still cause the job to fail gracefully during selection.

## Manual reconciliation

Run these commands from `learning-buddy-BE` with the intended replica-set `MONGO_URI` configured.

```sh
# All courses
npm run inventory:rebuild

# A specific course (replace the example ID)
npm run inventory:rebuild -- 0123456789abcdef01234567
```

The script reads the source data and upserts one snapshot per course. It does not change question records, accounts or attempts. Use the same MongoDB database and diagram assets as the backend deployment.

## Verification and remaining work

Focused automated tests cover eligibility, missing assets, duplicate imports, counts across dimensions, contiguous paper coverage, real E1 fingerprint/answer-key recognition (when the reviewed source manifest is present), exact sizing and timing, enrollment, and freshness after simulated imports. Run `npm test` and `npm run build`. The new inventory tests mock database operations or use local source fixtures, without connecting to the configured real database.

The backend build passed and all 14 backend unit tests passed (8 existing auth tests and 6 new inventory tests). The workspace owner's isolated replica-set HTTP integration run passed 24 checks, including:

- Correct live counts for the 356 copied NEET records across years and subjects, and empty inventory for JEE.
- Authentication, enrollment restrictions, and persisted inventory snapshots.
- Immediate visibility of a withdrawal and restoration through the configuration API. Withdrawing an E1 item disabled its full benchmark.
- Five-question 2024 practice generation with a 300-second duration and 20 maximum marks, plus the full 180-question E1 paper in the original order with a 10,800-second duration and 720 maximum marks.
- Finishing the generated synthetic attempts without disrupting the existing attempt API.

A separate background reconciliation test withdrew a scratch-database record without calling the configuration API. The stored inventory reflected the change within 28.1 seconds, and the test restored the record afterward. The scraper's 26 Python tests also passed after the workspace owner added expected-question metadata persistence.

The manual inventory rebuild was run successfully against the configured local MongoDB. The persisted `questioninventories` collection contains NEET with 356 total, verified and available questions (zero unverified) and JEE with zero questions. NEET coverage is E1 180/180 complete, R6 117/200 partial and Q4 59/200 partial; subject totals are Biology 185, Chemistry 83 and Physics 88. All question records currently have medium difficulty. These are verified counts at implementation time and will change when the question bank changes.

The compiled application was also tested in an isolated browser at desktop size and 320px. The frontend loaded the actual inventory contract, generated a five-question 2024 practice set matching its five-minute and 20-mark summary, completed the synthetic attempt, and showed the correct 20-mark maximum. The JEE screen blocked launch with an empty-state message. The existing user development servers were left running.

The inventory deliberately scans a course and its required diagram references on configuration reads, which is affordable for the current bank of hundreds of records. For a substantially larger bank, measure query/latency and consider an incremental change-stream projection with reconciliation. Serve the published diagram files in production. This milestone does not revise attempt timers, answer saving, finalization, scoring, or the frontend screen. Those are subsequent workstreams.
