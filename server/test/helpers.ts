import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before } from "node:test";
import type { ActivityPage, Group } from "@fairshare/shared";
import { type AppOptions, createApp } from "../src/app.ts";
import { createPool, migrate } from "../src/db.ts";
import { ChangeFeed } from "../src/events.ts";

let databases = 0;

export const PASSWORD = "test-password";

/** Start the app on its own throwaway database, so test files can run side by side. */
export function startApp(options: Partial<AppOptions> = {}) {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) throw new Error("Set DATABASE_URL to a PostgreSQL server where tests may create databases");
  const name = `fairshare_test_${process.pid}_${++databases}`;
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const admin = createPool(adminUrl);
  const pool = createPool(url.toString());
  const feed = new ChangeFeed(url.toString());
  const app = createApp({
    pool,
    feed,
    limits: { passwords: 1000, accounts: 1000, emails: 1000 },
    ...options,
  });
  const server = app.listen(0);

  before(async () => {
    await admin.query(`CREATE DATABASE ${name}`);
    await Promise.all([migrate(pool), migrate(pool)]); // starting two servers at once must be safe
    await feed.start();
  });
  after(async () => {
    await feed.stop();
    server.close();
    server.closeAllConnections();
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  return { pool, base: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api` };
}

export type TestApp = ReturnType<typeof startApp>;

export class Client {
  id = 0;
  email = "";
  cookie = "";
  readonly app: TestApp;

  constructor(app: TestApp) {
    this.app = app;
  }

  async raw(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const res = await fetch(this.app.base() + path, {
      method,
      headers: { "content-type": "application/json", cookie: this.cookie, ...headers },
      body: body === undefined ? null : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0] ?? "";
    return res;
  }

  /** Make a request, check its status and return the body. */
  // biome-ignore lint/suspicious/noExplicitAny: responses are checked by the assertions in each test
  async call(expected: number, method: string, path: string, body?: unknown): Promise<any> {
    const res = await this.raw(method, path, body);
    const text = await res.text();
    assert.equal(res.status, expected, `${method} ${path}: ${text}`);
    return text ? JSON.parse(text) : null;
  }

  group = (path: string): Promise<Group> => this.call(200, "GET", path);
  activity = (path: string): Promise<ActivityPage> => this.call(200, "GET", `${path}/activity`);
}

let counter = 0;
export async function signUp(app: TestApp, name: string): Promise<Client> {
  const client = new Client(app);
  client.email = `user${++counter}@example.com`;
  client.id = (
    await client.call(201, "POST", "/register", { name, email: client.email, password: PASSWORD })
  ).id;
  return client;
}

export async function groupOfThree(app: TestApp) {
  const [ana, ben, cy] = [await signUp(app, "Ana"), await signUp(app, "Ben"), await signUp(app, "Cy")];
  const { id } = await ana.call(201, "POST", "/groups", { name: "Trip", currency: "USD" });
  const path = `/groups/${id}`;
  const { inviteCode } = await ana.group(path);
  await ben.call(200, "POST", `/invites/${inviteCode}`);
  await cy.call(200, "POST", `/invites/${inviteCode}`);
  return { ana, ben, cy, id: id as number, path, inviteCode };
}

export function expense(paidBy: Client, among: Client[], amountCents = 1000, extra: object = {}) {
  return {
    description: "Hotel",
    amountCents,
    paidBy: paidBy.id,
    spentOn: "2026-03-14",
    split: "even",
    parts: among.map((person) => ({ userId: person.id, value: 1 })),
    requestId: crypto.randomUUID().replaceAll("-", ""),
    ...extra,
  };
}

export const balances = (group: Group) => group.members.map((member) => member.balanceCents);
