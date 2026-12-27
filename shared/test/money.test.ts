import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAmount, toDecimal } from "../src/index.ts";

test("parseAmount reads what people type", () => {
  const cases: [string, number | null][] = [
    ["12", 1200],
    ["12.5", 1250],
    [" 0.07 ", 7],
    ["1,234.50", 123450],
    ["1,00,000", 10000000],
    ["19.99", 1999],
    ["0", 0],
    ["", null],
    ["12,50", null],
    ["12.345", null],
    ["-5", null],
    ["1e3", null],
    ["12.", null],
    ["1000000.01", null],
  ];
  for (const [input, expected] of cases) assert.equal(parseAmount(input, "USD"), expected, input);
});

test("currencies without decimals use whole units", () => {
  assert.equal(parseAmount("1,500", "JPY"), 1500);
  assert.equal(parseAmount("1500.5", "JPY"), null);
  assert.equal(toDecimal(1500, "JPY"), "1500");
});

test("toDecimal and parseAmount are inverses", () => {
  for (const cents of [0, 1, 9, 10, 99, 100, 101, 123456]) {
    assert.equal(parseAmount(toDecimal(cents, "USD"), "USD"), cents);
  }
  assert.equal(toDecimal(-5, "USD"), "-0.05");
});
