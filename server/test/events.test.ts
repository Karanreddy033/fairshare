import assert from "node:assert/strict";
import { test } from "node:test";
import { type Client, expense, groupOfThree, signUp, startApp } from "./helpers.ts";

const app = startApp();

/** Open an event stream and collect the group ids it announces. */
async function listen(client: Client) {
  const res = await client.raw("GET", "/events");
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  const seen: number[] = [];
  let ended = false;
  void (async () => {
    const decoder = new TextDecoder();
    for await (const bytes of res.body as ReadableStream<Uint8Array>) {
      const chunk = decoder.decode(bytes, { stream: true });
      for (const [, data] of chunk.matchAll(/^data: (.*)$/gm)) seen.push(JSON.parse(data ?? "").groupId);
    }
  })()
    .catch(() => {})
    .finally(() => {
      ended = true;
    });
  return { seen, ended: () => ended };
}

async function until(condition: () => boolean) {
  for (let i = 0; i < 100 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(condition(), "timed out");
}

test("members hear about changes and outsiders do not", async () => {
  const { ana, ben, id, path } = await groupOfThree(app);
  const eve = await signUp(app, "Eve");
  const [toBen, toEve] = [await listen(ben), await listen(eve)];
  await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ben]));
  await until(() => toBen.seen.length > 0);
  await ana.call(400, "POST", `${path}/expenses`, expense(ana, [eve])); // rolled back, so not announced
  await ana.call(204, "PATCH", path, { name: "Renamed" });
  await until(() => toBen.seen.length > 1);
  assert.deepEqual(toBen.seen, [id, id]);
  assert.deepEqual(toEve.seen, []);
});

test("live updates recover when the database drops the connection", async () => {
  const { ana, ben, id, path } = await groupOfThree(app);
  const before = await listen(ben);
  await app.pool.query(
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND query LIKE 'LISTEN%'",
  );
  await until(before.ended); // the browser reconnects at this point
  const after = await listen(ben);
  await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ben]));
  await until(() => after.seen.length > 0);
  assert.deepEqual(after.seen, [id]);
});
