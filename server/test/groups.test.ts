import assert from "node:assert/strict";
import { test } from "node:test";
import { balances, Client, expense, groupOfThree, signUp, startApp } from "./helpers.ts";

const app = startApp();

test("people outside a group cannot see or change it", async () => {
  const { ana, path } = await groupOfThree(app);
  const eve = await signUp(app, "Eve");
  const { id } = await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ana]));
  await new Client(app).call(401, "GET", path);
  const attempts: [string, string, unknown?][] = [
    ["GET", path],
    ["GET", `${path}/activity`],
    ["GET", `${path}/export.csv`],
    ["POST", `${path}/expenses`, expense(ana, [ana])],
    ["DELETE", `${path}/expenses/${id}`, { revision: 3 }],
    ["PATCH", path, { name: "Mine" }],
    ["POST", `${path}/invite`],
    ["POST", `${path}/leave`],
  ];
  for (const [method, target, body] of attempts) await eve.call(404, method, target, body);

  // Going through a group of her own must not reach someone else's expense either.
  const own = `/groups/${(await eve.call(201, "POST", "/groups", { name: "Eve's", currency: "EUR" })).id}`;
  await eve.call(404, "DELETE", `${own}/expenses/${id}`, { revision: 0 });
  await eve.call(404, "PUT", `${own}/expenses/${id}`, { ...expense(eve, [eve]), revision: 0 });
  assert.deepEqual(
    (await eve.call(200, "GET", "/groups")).map((g: { name: string }) => g.name),
    ["Eve's"],
  );
});

test("invite links preview, join, and stop working once replaced", async () => {
  const { ana, path, inviteCode } = await groupOfThree(app);
  const dee = await signUp(app, "Dee");
  assert.deepEqual(await dee.call(200, "GET", `/invites/${inviteCode}`), {
    id: Number(path.split("/")[2]),
    name: "Trip",
    members: ["Ana", "Ben", "Cy"],
    joined: false,
  });
  await ana.call(204, "POST", `${path}/invite`);
  await dee.call(404, "POST", `/invites/${inviteCode}`);
  const fresh = (await ana.group(path)).inviteCode;
  await dee.call(200, "POST", `/invites/${fresh}`);
  await dee.call(200, "POST", `/invites/${fresh}`); // joining twice is harmless
  assert.equal((await dee.group(path)).members.length, 4);
});

test("the group list shows your own balance", async () => {
  const { ana, ben, path } = await groupOfThree(app);
  await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ana, ben], 5000));
  const [group] = await ben.call(200, "GET", "/groups");
  assert.equal(group.balanceCents, -2500);
  assert.deepEqual(group.members, ["Ana", "Ben", "Cy"]);
});

test("you can leave once settled, and rejoin later", async () => {
  const { ana, ben, cy, path, inviteCode } = await groupOfThree(app);
  const { id } = await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ana, ben], 1000));
  await ben.call(409, "POST", `${path}/leave`);
  const { revision } = await ben.group(path);
  await ben.call(201, "POST", `${path}/payments`, {
    from: ben.id,
    to: ana.id,
    amountCents: 500,
    paidOn: "2026-03-15",
    revision,
  });
  await ben.call(204, "POST", `${path}/leave`);
  await ben.call(404, "GET", path);

  const group = await ana.group(path);
  assert.deepEqual(
    group.members.map((m) => m.active),
    [true, false, true],
  );
  assert.deepEqual(balances(group), [0, 0, 0]);
  // His settled share is now protected from changes.
  await ana.call(409, "DELETE", `${path}/expenses/${id}`, { revision: group.revision });
  await ana.call(409, "POST", `${path}/expenses`, expense(cy, [ana, ben]));

  await ben.call(200, "POST", `/invites/${inviteCode}`);
  await ana.call(204, "DELETE", `${path}/expenses/${id}`, { revision: (await ana.group(path)).revision });
  assert.deepEqual(balances(await ben.group(path)), [-500, 500, 0]);
});

test("a group is deleted when its last member leaves", async () => {
  const ana = await signUp(app, "Ana");
  const { id } = await ana.call(201, "POST", "/groups", { name: "Solo", currency: "JPY" });
  await ana.call(201, "POST", `/groups/${id}/expenses`, expense(ana, [ana]));
  await ana.call(204, "POST", `/groups/${id}/leave`);
  const { rows } = await app.pool.query("SELECT FROM groups WHERE id = $1", [id]);
  assert.equal(rows.length, 0);
});
