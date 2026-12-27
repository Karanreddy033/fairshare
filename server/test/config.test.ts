import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { readConfig } from "../src/config.ts";

const SECRET = "s3cret-Value";

test("a valid address is accepted, with defaults for the rest", () => {
  const DATABASE_URL = `postgresql://owner:${SECRET}@ep-calm-1.example.com/db?sslmode=require`;
  assert.deepEqual(readConfig({ DATABASE_URL: ` ${DATABASE_URL}\n` }), {
    DATABASE_URL,
    PORT: 3000,
    HTTPS: false,
    TRUST_PROXY: 0,
  });
});

test("problems are explained without repeating the value", () => {
  const cases: [string | undefined, RegExp][] = [
    [undefined, /is missing/],
    [SECRET, /starts with postgresql/],
    [`${SECRET}@`, /starts with postgresql/],
    [`https://owner:${SECRET}@example.com`, /starts with postgresql/],
    ["postgresql://owner:****************@example.com/db", /hidden password/],
    [`postgresql://owner:${SECRET}@ep-calm-1-pooler.example.com/db`, /pooling off/],
  ];
  for (const [DATABASE_URL, expected] of cases) {
    assert.throws(
      () => readConfig({ DATABASE_URL }),
      (error: Error) => expected.test(error.message) && !String(error.stack).includes(SECRET),
      String(expected),
    );
  }
});

test("a failed start prints the problem and nothing secret", () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["src/index.ts"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, DATABASE_URL: `${SECRET}@` },
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.match(stderr, /DATABASE_URL must be a PostgreSQL address/);
  assert.ok(!`${stdout}${stderr}`.includes(SECRET));
});
