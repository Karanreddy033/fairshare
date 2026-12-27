import assert from "node:assert/strict";
import { randomBytes, scryptSync } from "node:crypto";
import { test } from "node:test";
import { Client, PASSWORD, signUp, startApp } from "./helpers.ts";

const app = startApp();
const limited = startApp({ limits: { passwords: 2, accounts: 1000, emails: 1000 } });

test("sign up, sign in and sign out", async () => {
  const ana = await signUp(app, "Ana");
  const other = new Client(app);
  await other.call(409, "POST", "/register", {
    name: "X",
    email: ana.email.toUpperCase(),
    password: PASSWORD,
  });
  await other.call(401, "POST", "/login", { email: ana.email, password: "wrong-password" });
  await other.call(401, "POST", "/login", { email: "nobody@example.com", password: PASSWORD });
  assert.deepEqual(await other.call(200, "GET", "/session"), { user: null, emailEnabled: false });

  const res = await other.raw("POST", "/login", { email: ana.email, password: PASSWORD });
  assert.match(res.headers.get("set-cookie") ?? "", /HttpOnly; SameSite=Lax/);
  assert.deepEqual(await res.json(), {
    id: ana.id,
    name: "Ana",
    email: ana.email,
    emailVerified: false,
  });

  const copied = ana.cookie;
  await ana.call(204, "POST", "/logout");
  ana.cookie = copied;
  await ana.call(401, "GET", "/groups");
});

test("changing the password signs out other devices", async () => {
  const phone = await signUp(app, "Ana");
  const laptop = new Client(app);
  await laptop.call(200, "POST", "/login", { email: phone.email, password: PASSWORD });
  await laptop.call(400, "POST", "/account/password", {
    current: "not-my-password",
    next: "a-better-password",
  });
  await laptop.call(400, "POST", "/account/password", { current: PASSWORD, next: "short" });
  await laptop.call(204, "POST", "/account/password", { current: PASSWORD, next: "a-better-password" });
  await laptop.call(200, "GET", "/groups");
  await phone.call(401, "GET", "/groups");
  await phone.call(401, "POST", "/login", { email: phone.email, password: PASSWORD });
  await phone.call(200, "POST", "/login", { email: phone.email, password: "a-better-password" });
});

test("names can be changed", async () => {
  const ana = await signUp(app, "Ana");
  await ana.call(200, "PATCH", "/account", { name: "  Ana María " });
  assert.equal((await ana.call(200, "GET", "/session")).user.name, "Ana María");
  await ana.call(400, "PATCH", "/account", { name: " " });
});

test("password hashes from version 1 still work", async () => {
  const ana = await signUp(app, "Ana");
  const salt = randomBytes(16);
  const old = `${salt.toString("hex")}:${scryptSync(PASSWORD, salt, 64).toString("hex")}`;
  await app.pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [old, ana.id]);
  await ana.call(200, "POST", "/login", { email: ana.email, password: PASSWORD });
});

test("repeated wrong passwords are slowed down", async () => {
  const ana = await signUp(limited, "Ana");
  const login = (password: string) => ({ email: ana.email, password });
  for (let i = 0; i < 3; i++) await ana.call(200, "POST", "/login", login(PASSWORD)); // successes do not count
  await ana.call(401, "POST", "/login", login("wrong-1"));
  await ana.call(401, "POST", "/login", login("wrong-2"));
  await ana.call(429, "POST", "/login", login(PASSWORD));
});

test("cross-site writes are refused and security headers are set", async () => {
  const ana = await signUp(app, "Ana");
  const body = { name: "Trip", currency: "USD" };
  for (const site of ["cross-site", "same-site"]) {
    assert.equal((await ana.raw("POST", "/groups", body, { "sec-fetch-site": site })).status, 403);
  }
  const res = await ana.raw("POST", "/groups", body, { "sec-fetch-site": "same-origin" });
  assert.equal(res.status, 201);
  assert.match(res.headers.get("content-security-policy") ?? "", /script-src 'self'/);
  assert.equal(res.headers.get("cache-control"), "no-store");
});
