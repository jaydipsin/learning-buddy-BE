# Blitz multiplayer battle

## Audit and changes

The original battle waited for two ready confirmations, advanced a single shared question index every 12 seconds and used average time on correct answers to break ties. A completed player could not leave the question screen early. The server now schedules a three-second versus countdown and a single battle deadline. Each accepted answer advances its owner immediately. The other player's question remains in place.

| Backend files | Responsibility |
| --- | --- |
| `src/services/blitz-game.service.ts`, `src/models/blitz-match.model.ts` | Central timing rules, immutable question snapshot, independent progress, completion times, private projections, early wins and final scoring |
| `src/services/blitz.service.ts`, `src/models/blitz-seat.model.ts` | Transactional pairing, a single seat per account, connection ownership, deadline recovery and course-level activity |
| `src/services/blitz-matchmaking.ts`, `src/services/blitz-activity.service.ts` | Comparable matchmaking scores and exclusion of simultaneous mock tests |
| `src/realtime/blitz.socket.ts` | Authenticated commands, per-account ordering, duplicate tab replacement, private updates and restart recovery |
| `src/models/course.model.ts`, `src/scripts/import-blitz-bank.ts` | Course enablement and the ten-question inventory requirement |
| `tests/blitz-game.test.ts`, `tests/blitz-matchmaking.test.ts`, `tests/blitz-live.integration.ts` | Deterministic boundary tests, score-based pairing and concurrent authenticated clients |

The frontend changes are described in [the student experience notes](../learning-buddy-FE/BLITZ_FIXES.md). The earlier Blitz plan describes the original rules. This document describes the current protocol.

## Configuration and lifecycle

Set `BLITZ_DURATION_SECONDS` (default 120) and `BLITZ_RECONNECT_GRACE_MS` (default 15000) on the backend. Both accept positive integers. The server freezes the duration, grace, start and end when it creates a match. All standard battles have two students and ten distinct verified questions. The existing import command requires a reviewed bank and explicit course enablement. The course's old duration list is ignored.

1. A connected student waits until paired or canceled. A disconnected search becomes ineligible immediately and expires after the grace period. A reconnect can reclaim it. Joining locks the same user record used by mock-test preparation and serializes course pairing.
2. The oldest eligible student gets a random compatible opponent from the same course and format. The server averages the last ten eligible same-course Blitz scores out of ten. New students start at five. Forfeits and legacy no-contests are excluded. The allowed score gap starts at one point, grows to two after ten seconds and three after twenty seconds.
3. `countdown → active → decided → finished` is the early-win path. An undecided game can finish directly from `active`. Canceling before the start closes both seats. If both players exhaust their grace periods before a result is certain, the battle is abandoned. A disconnected player can resume during grace. The shared deadline always continues.
4. Player status progresses from `matched` to `playing`, then to `finished`, `timed-out` or `forfeited`. Connection status is separate. A completed player can see a pending screen while the opponent continues. Both seats remain reserved through the end of the battle.

## Scoring and disclosure

The server compares correct counts first, then elapsed time to the tenth accepted answer. Unanswered questions count as incorrect. An unfinished player's effective time is the global deadline. Identical counts and completion timestamps produce a draw.

For a completed player, the opponent's maximum equals their correct answers so far plus ten minus their submitted count. A higher score secures an immediate win. An equal score also secures it once a faster or simultaneous finish is impossible. When the opponent is on question ten and both could finish in the same server millisecond, the engine preserves the possibility of an exact draw until that millisecond passes.

An early winner sees only their own result. The opponent receives an ordinary playing view and can continue answering. Review, opponent statistics and dashboard totals become available at finalization. A forfeit review includes only released questions. A later disconnect or forfeit cannot reverse a decided winner.

The versioned match write, private request receipt and seat updates share one MongoDB transaction. The winner is stored once. Identical request IDs safely replay within the seven-day retention period and changed payloads are rejected. The existing matchmaking score and activity totals are derived from completed matches, so a retry cannot increment a reward twice. The application has no separate competitive rewards ledger.

## Database and network contracts

`blitzmatches` v2 stores `players[]` with individual status, progress, completion and disconnect timestamps, a private winner, an immutable question set and a terminal result. `deadline` schedules the next server transition. Public clocks use `startsAt` and `endsAt`. `blitzseats` stores one account's current socket ID and an expiry for disconnected searches. Finished v1 results remain readable. A live v1 match is canceled when recovered because its shared question state cannot be converted to two independent positions.

Authenticated REST endpoints under `/api/blitz` retain their existing paths. Configuration returns `courseId`, `questionCount`, `rulesVersion` and `durations` with one configured value or an empty list. `/state` and `/matches/:matchId` return the viewer's projection. `/matches/:matchId/result` returns an authorized early or complete result, otherwise HTTP 409. Outsiders receive 404.

The `/blitz` Socket.IO namespace uses an access token and verifies the session on every command. All mutations require a UUID `requestId`. Acknowledgments return `{ok:true,state}` or `{ok:false,code,message}`.

| Command | Additional fields |
| --- | --- |
| `queue:join` | `courseId` |
| `queue:cancel` | None |
| `match:leave` | `matchId`, `intent` of `cancel` during countdown or `forfeit` in play |
| `match:answer` | `matchId`, expected zero-based `roundIndex`, zero-based `optionIndex` |
| `match:sync` | Optional `matchId`. Read-only, no request ID required. |

`blitz:state` delivers a private versioned snapshot. The player sees `idle`, `waiting`, `countdown`, `playing`, `pending`, `finished`, `canceled` or `abandoned`. During play, only the current question, individual progress, opponent progress, profiles and shared timing are available. A new socket replaces the old one via `blitz:replaced`. Expiry sends `blitz:auth-expired`. There is no ready command or shared result broadcast.

## Verification and rollout

Run `npm run build` and `npm test` in the backend. Run `npm run test:blitz:live` with `BLITZ_TEST_MONGO_URI` pointing to a dedicated replica set. The suite creates and cleans up a uniquely named database. Use `npm run build` and `npm test -- --watch=false` in the frontend.

For a manual check, use two independent browser profiles and different verified students enrolled in the same enabled course. Finish or discard any outstanding mock tests first.

1. Click Play Blitz in the first dashboard. Confirm the search continues. Start the second search and confirm the countdown opens automatically with only Cancel. Cancel and check that both return home.
2. Start again. Answer twice in the first browser, leaving the second on question one. Compare both progress bars and the shared clock. Refresh the first browser and verify question three and the original deadline.
3. Complete all ten in the first browser. With ten correct, check the immediate private win. With eight correct and two wrong, the result remains pending while the opponent can still score nine or ten. Have the opponent miss enough questions to make the win certain. Check that the remaining player can still answer and that only the completed player sees the win.
4. Finish or allow the deadline to expire. Compare both results, time and review. Reopen history and check that the match appears once. Try another tab for the same user and confirm that the older connection loses control.

The current transport assumes one application instance. A restart treats previous socket IDs as disconnected. The recovery worker checks persisted deadlines and waiting groups every 500 ms. Large queues require load testing because the selection pass scans waiting students and can compare multiple candidates per student. Production proxy behavior and multi-instance delivery require separate verification. The local NEET and JEE banks each have ten questions, so repeat games reuse the entire set. A larger reviewed pool is needed for competitive variety. Public avatars use approved Google image URLs with initials as fallback.
