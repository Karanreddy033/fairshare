import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createApp } from "../src/app.js";
import { createPool, migrate } from "../src/db.js";

// Everything runs in a throwaway schema, so existing data is never touched.
const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL to a PostgreSQL database to run the API tests");
const schema = `test_${process.pid}_${Date.now()}`;
const admin = createPool(url);
const testUrl = new URL(url);
testUrl.searchParams.set("options", `-c search_path=${schema}`);
const pool = createPool(testUrl.toString());
const server = createApp(pool).listen(0);
const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

before(async () => {
  await admin.query(`CREATE SCHEMA ${schema}`);
  await Promise.all([migrate(pool), migrate(pool)]); // parallel starts must be safe
});
after(async () => {
  server.close();
  server.closeAllConnections();
  await pool.end();
  await admin.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin.end();
});

class Client {
  id = 0;
  cookie = "";
  async call(method: string, path: string, body?: unknown) {
    const res = await fetch(base() + path, {
      method,
      headers: { "content-type": "application/json", cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0]!;
    const raw = await res.text();
    return { status: res.status, body: raw ? JSON.parse(raw) : null, setCookie: set };
  }
}

let counter = 0;
async function signUp(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/register", { name, email: `user${++counter}@example.com`, password: "test-password" });
  assert.equal(res.status, 201);
  client.id = res.body.id;
  return client;
}

async function groupOfThree() {
  const [ana, ben, cy] = [await signUp("Ana"), await signUp("Ben"), await signUp("Cy")];
  const { id } = (await ana.call("POST", "/groups", { name: "Trip" })).body;
  const { inviteCode } = (await ana.call("GET", `/groups/${id}`)).body;
  for (const c of [ben, cy]) assert.equal((await c.call("POST", "/groups/join", { inviteCode })).status, 200);
  return { ana, ben, cy, path: `/groups/${id}` };
}

test("accounts: register, reject bad logins, log out", async () => {
  const ana = await signUp("Ana");
  const email = `user${counter}@example.com`;
  assert.equal((await new Client().call("POST", "/register", { name: "X", email: email.toUpperCase(), password: "test-password" })).status, 409);
  assert.equal((await new Client().call("POST", "/login", { email, password: "wrong-password" })).status, 401);
  const login = await new Client().call("POST", "/login", { email, password: "test-password" });
  assert.equal(login.status, 200);
  assert.equal("password_hash" in login.body, false);
  assert.match(login.setCookie!, /HttpOnly/);
  const oldCookie = ana.cookie;
  assert.equal((await ana.call("POST", "/logout")).status, 204);
  ana.cookie = oldCookie;
  assert.equal((await ana.call("GET", "/me")).status, 401, "a logged-out session cannot be reused");
});

test("expenses, balances and payments add up", async () => {
  const { ana, ben, cy, path } = await groupOfThree();
  const everyone = [ana.id, ben.id, cy.id];
  assert.equal((await ana.call("POST", `${path}/expenses`, { description: "Hotel", amountCents: 1000, paidBy: ana.id, participants: everyone })).status, 201);
  let group = (await ben.call("GET", path)).body;
  assert.deepEqual(group.members.map((m: { balanceCents: number }) => m.balanceCents), [666, -333, -333]);
  assert.equal(group.settlement.length, 2);
  for (const t of group.settlement) {
    assert.equal((await ana.call("POST", `${path}/payments`, { from: t.from, to: t.to, amountCents: t.cents })).status, 201);
  }
  group = (await cy.call("GET", path)).body;
  assert.deepEqual(group.settlement, []);
  assert.equal((await ana.call("DELETE", `${path}/expenses/${group.expenses[0].id}`)).status, 204);
  group = (await cy.call("GET", path)).body;
  assert.equal(group.expenses.length, 0);
});

test("outsiders cannot see or change a group", async () => {
  const { ana, path } = await groupOfThree();
  const eve = await signUp("Eve");
  assert.equal((await new Client().call("GET", path)).status, 401);
  assert.equal((await eve.call("GET", path)).status, 404);
  const expense = { description: "x", amountCents: 100, paidBy: ana.id, participants: [ana.id] };
  assert.equal((await eve.call("POST", `${path}/expenses`, expense)).status, 404);
  const { id } = (await ana.call("POST", `${path}/expenses`, expense)).body;
  const own = (await eve.call("POST", "/groups", { name: "Eve's" })).body;
  assert.equal((await eve.call("DELETE", `/groups/${own.id}/expenses/${id}`)).status, 404);
  assert.deepEqual((await eve.call("GET", "/groups")).body, [own]);
});

test("invalid input is rejected and leaves nothing behind", async () => {
  const { ana, path } = await groupOfThree();
  const eve = await signUp("Eve");
  const good = { description: "x", amountCents: 100, paidBy: ana.id, participants: [ana.id] };
  for (const bad of [{ amountCents: 0 }, { amountCents: 1.5 }, { participants: [] }, { participants: [ana.id, ana.id] },
    { participants: [ana.id, eve.id] }, { paidBy: eve.id }, { description: " " }]) {
    assert.equal((await ana.call("POST", `${path}/expenses`, { ...good, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await ana.call("POST", `${path}/payments`, { from: ana.id, to: ana.id, amountCents: 5 })).status, 400);
  assert.equal((await ana.call("GET", path)).body.expenses.length, 0);
});
