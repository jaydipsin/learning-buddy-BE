import assert from "node:assert/strict";
import { test } from "node:test";
import { matchPoints, selectPair } from "../src/services/blitz-matchmaking.js";

const now = 100_000;
const seat = (matchPoints: number, waitedMs = 0) => ({ matchPoints, joinedAt: now - waitedMs });

test("match points use a neutral starting value and normalize each game to ten questions", () => {
  assert.equal(matchPoints([]), 5);
  assert.equal(matchPoints([{ correct: 0, durationSeconds: 60 }]), 0);
  assert.equal(matchPoints([{ correct: 4, durationSeconds: 60 }, { correct: 2, durationSeconds: 120 }]), 5);
  assert.equal(matchPoints([{ correct: 3, durationSeconds: 60 }, { correct: 7, durationSeconds: 120 }]), 6.5);
  assert.equal(matchPoints([{ correct: 8, durationSeconds: 45, questionCount: 10 }]), 8);
});

test("the oldest compatible anchor can draw any eligible opponent, skipping distant scores", () => {
  const anchor = seat(5, 1000);
  const far = seat(8, 900);
  const first = seat(4, 800);
  const second = seat(6, 700);
  const waiting = [anchor, far, first, second];
  assert.deepEqual(selectPair(waiting, now, count => {
    assert.equal(count, 2);
    return 0;
  }), [anchor, first]);
  assert.deepEqual(selectPair(waiting, now, count => count - 1), [anchor, second]);
  assert.equal(selectPair([anchor], now), undefined);
  assert.equal(selectPair([], now), undefined);
});

test("an incompatible oldest seat cannot block a later pair and missing scores default to five", () => {
  const oldest = seat(10, 40_000);
  const legacy = { joinedAt: now - 500 };
  const compatible = seat(4);
  assert.deepEqual(selectPair([oldest, legacy, compatible], now), [legacy, compatible]);
  assert.equal(selectPair([oldest, legacy], now), undefined);
});

test("decimal scores exactly one point apart are eligible in either order", () => {
  for (const [older, newer] of [[4.4, 3.4], [3.4, 4.4]]) {
    const waiting = [seat(older, 100), seat(newer)];
    assert.deepEqual(selectPair(waiting, now), waiting);
  }
});

test("only the older student's wait widens the inclusive gap at ten and twenty seconds, capped at three", () => {
  const newer = seat(6);
  for (const [wait, gap] of [[0, 1], [9_999, 1], [10_000, 2], [19_999, 2], [20_000, 3], [59_999, 3]]) {
    const allowed = seat(6 - gap, wait);
    const blocked = seat(6 - gap - 0.1, wait);
    assert.deepEqual(selectPair([allowed, newer], now), [allowed, newer]);
    assert.equal(selectPair([blocked, newer], now), undefined);
  }
});
