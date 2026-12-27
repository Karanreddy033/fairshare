import assert from "node:assert/strict";
import { test } from "node:test";
import { allocate, computeShares } from "../src/index.ts";

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

test("allocate always adds up and stays within a cent of the exact share", () => {
  let seed = 11;
  const next = (max: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % max;
  };
  for (let round = 0; round < 2000; round++) {
    const cents = 1 + next(100_000_000);
    const weights = Array.from({ length: 1 + next(12) }, () => 1 + next(1000));
    const parts = allocate(cents, weights);
    assert.equal(sum(parts), cents);
    parts.forEach((part, i) => {
      assert.ok(Math.abs(part - (cents * (weights[i] ?? 0)) / sum(weights)) < 1);
    });
  }
});

test("spare cents do not always land on the same person", () => {
  const extra = [0, 0, 0];
  for (let base = 1; base <= 300; base++) {
    allocate(base * 3 + 1, [1, 1, 1]).forEach((part, i) => {
      extra[i] = (extra[i] ?? 0) + part - base;
    });
  }
  assert.deepEqual(extra, [100, 100, 100]);
});

test("shares split in proportion, whatever order people are listed in", () => {
  const parts = [
    { userId: 2, value: 1 },
    { userId: 1, value: 2 },
  ];
  const expected = [
    { userId: 1, cents: 667 },
    { userId: 2, cents: 333 },
  ];
  assert.deepEqual(computeShares("shares", 1000, parts), expected);
  assert.deepEqual(computeShares("shares", 1000, parts.toReversed()), expected);
});

test("exact amounts must match the total", () => {
  const parts = [
    { userId: 1, value: 700 },
    { userId: 2, value: 300 },
  ];
  assert.deepEqual(computeShares("exact", 1000, parts), [
    { userId: 1, cents: 700 },
    { userId: 2, cents: 300 },
  ]);
  assert.throws(() => computeShares("exact", 1001, parts), /add up/);
  assert.throws(() => computeShares("even", 1000, []), /at least one/);
});
