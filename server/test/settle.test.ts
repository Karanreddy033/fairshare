import assert from "node:assert/strict";
import { test } from "node:test";
import type { Transfer } from "@fairshare/shared";
import { type Balance, settle, settleGreedy } from "../src/settle.ts";

const toBalances = (cents: number[]): Balance[] => cents.map((c, i) => ({ userId: i + 1, cents: c }));

function assertSettles(balances: Balance[], transfers: Transfer[]) {
  const left = new Map(balances.map((b) => [b.userId, b.cents]));
  for (const t of transfers) {
    assert.ok(t.cents > 0);
    left.set(t.from, (left.get(t.from) ?? 0) + t.cents);
    left.set(t.to, (left.get(t.to) ?? 0) - t.cents);
  }
  assert.ok(
    [...left.values()].every((c) => c === 0),
    "every balance ends at zero",
  );
}

/** Independent check: try every way to pay off the first open balance. */
function bruteForce(cents: number[]): number {
  const [first, ...rest] = cents.filter((c) => c !== 0);
  if (first === undefined) return 0;
  let best = Infinity;
  rest.forEach((other, i) => {
    if (first * other < 0) best = Math.min(best, 1 + bruteForce(rest.with(i, other + first)));
  });
  return best;
}

function random(seed: number) {
  let state = seed;
  return (max: number) => {
    state = (state * 48271) % 2147483647;
    return state % max;
  };
}

test("settle handles empty and already settled groups", () => {
  assert.deepEqual(settle([]), []);
  assert.deepEqual(settle(toBalances([0, 0])), []);
});

test("settle rejects balances that do not sum to zero", () => {
  assert.throws(() => settle(toBalances([5, -4])));
});

test("settle beats greedy when separate subgroups cancel out", () => {
  const balances = toBalances([-6, -4, -5, 3, 3, 9]);
  assert.equal(settleGreedy(balances).length, 5);
  const transfers = settle(balances);
  assertSettles(balances, transfers);
  assert.equal(transfers.length, 4);
});

test("settle matches brute force on 300 random groups", () => {
  const next = random(42);
  for (let round = 0; round < 300; round++) {
    const cents = Array.from({ length: 2 + next(5) }, () => next(13) - 6);
    cents.push(-cents.reduce((a, b) => a + b, 0));
    const balances = toBalances(cents);
    const transfers = settle(balances);
    assertSettles(balances, transfers);
    assert.equal(transfers.length, bruteForce(cents), `balances: ${cents}`);
  }
});

test("large groups still settle in at most n - 1 transfers", () => {
  const next = random(7);
  const cents = Array.from({ length: 60 }, () => next(20001) - 10000);
  cents.push(-cents.reduce((a, b) => a + b, 0));
  const balances = toBalances(cents);
  const transfers = settle(balances);
  assertSettles(balances, transfers);
  assert.ok(transfers.length <= 60);
});
