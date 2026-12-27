import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { EmailMessage } from "../src/email.ts";
import { Client, PASSWORD, signUp, startApp } from "./helpers.ts";

const outbox: EmailMessage[] = [];
let broken = false;
const app = startApp({
  email: {
    appUrl: "https://fairshare.example.com",
    send: async (message) => {
      if (broken) throw new Error("service is down");
      outbox.push(message);
    },
  },
});
const limited = startApp({
  limits: { passwords: 1000, accounts: 1000, emails: 2 },
  email: { appUrl: "https://fairshare.example.com", send: async () => {} },
});
const NEW_PASSWORD = "a-better-password";

beforeEach(() => {
  outbox.length = 0;
  broken = false;
});

const sentTo = (email: string, subject: RegExp) =>
  outbox.filter((m) => m.to === email && subject.test(m.subject));

async function waitForEmail(email: string, subject: RegExp, count = 1): Promise<EmailMessage> {
  for (let i = 0; i < 100 && sentTo(email, subject).length < count; i++)
    await new Promise((r) => setTimeout(r, 20));
  const found = sentTo(email, subject);
  assert.equal(found.length, count, `${subject} to ${email}`);
  return found.at(-1) as EmailMessage;
}

function tokenIn(message: EmailMessage, page: string): string {
  const [, token] =
    new RegExp(`https://fairshare\\.example\\.com/${page}#([\\w-]+)`).exec(message.text) ?? [];
  assert.ok(token, message.text);
  assert.ok(message.html.includes(token));
  return token;
}

/** Skip the wait between emails. */
const later = (email: string, by = "2 minutes") =>
  app.pool.query(
    `UPDATE email_tokens SET created_at = created_at - $2::interval, expires_at = expires_at - $2::interval
     WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
    [email, by],
  );

async function requestReset(email: string, count = 1, typed = email) {
  await new Client(app).call(202, "POST", "/password/forgot", { email: typed });
  return tokenIn(await waitForEmail(email, /^Reset/, count), "reset-password");
}

test("a forgotten password can be replaced once, which signs out every device", async () => {
  const ana = await signUp(app, "Ana");
  const token = await requestReset(ana.email, 1, ana.email.toUpperCase());
  const browser = new Client(app);
  await browser.call(400, "POST", "/password/reset", { token, password: "short" });
  const user = await browser.call(200, "POST", "/password/reset", { token, password: NEW_PASSWORD });
  assert.deepEqual(user, { id: ana.id, name: "Ana", email: ana.email, emailVerified: true });
  await browser.call(200, "GET", "/groups");
  await ana.call(401, "GET", "/groups");
  await ana.call(401, "POST", "/login", { email: ana.email, password: PASSWORD });
  await ana.call(200, "POST", "/login", { email: ana.email, password: NEW_PASSWORD });
  await browser.call(400, "POST", "/password/reset", { token, password: "another-password" });
  await waitForEmail(ana.email, /was changed/);
});

test("using one link cancels the others, and links expire", async () => {
  const ana = await signUp(app, "Ana");
  const first = await requestReset(ana.email);
  await later(ana.email);
  const second = await requestReset(ana.email, 2);
  await new Client(app).call(200, "POST", "/password/reset", { token: second, password: NEW_PASSWORD });
  await new Client(app).call(400, "POST", "/password/reset", { token: first, password: NEW_PASSWORD });
  await later(ana.email);
  const third = await requestReset(ana.email, 3);
  await later(ana.email, "61 minutes");
  await new Client(app).call(400, "POST", "/password/reset", { token: third, password: NEW_PASSWORD });
});

test("unknown addresses get the same answer and no email", async () => {
  const ana = await signUp(app, "Ana");
  await waitForEmail(ana.email, /^Confirm/);
  const known = await new Client(app).raw("POST", "/password/forgot", { email: ana.email });
  await waitForEmail(ana.email, /^Reset/);
  const unknown = await new Client(app).raw("POST", "/password/forgot", { email: "nobody@example.com" });
  assert.equal(known.status, unknown.status);
  assert.equal(await known.text(), await unknown.text());
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(outbox.length, 2);
});

test("an inbox cannot be flooded, even by requests at the same moment", async () => {
  const ana = await signUp(app, "Ana");
  const ask = () => new Client(app).call(202, "POST", "/password/forgot", { email: ana.email });
  await Promise.all(Array.from({ length: 8 }, ask));
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(sentTo(ana.email, /^Reset/).length, 1);
  for (let i = 0; i < 8; i++) {
    await later(ana.email);
    await ask();
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.equal(sentTo(ana.email, /^Reset/).length, 5);
});

test("one visitor cannot use up the daily emails", async () => {
  const visitor = new Client(limited);
  await visitor.call(202, "POST", "/password/forgot", { email: "a@example.com" });
  await visitor.call(202, "POST", "/password/forgot", { email: "b@example.com" });
  await visitor.call(429, "POST", "/password/forgot", { email: "c@example.com" });
});

test("a new account is asked to confirm its address", async () => {
  const ana = await signUp(app, "Click <b>here</b>");
  const message = await waitForEmail(ana.email, /^Confirm/);
  assert.ok(
    !`${message.subject}${message.text}${message.html}`.includes("here</b>"),
    "names stay out of emails",
  );
  const token = tokenIn(message, "confirm-email");
  assert.equal((await ana.call(200, "GET", "/session")).user.emailVerified, false);
  await ana.call(400, "POST", "/password/reset", { token, password: NEW_PASSWORD }); // wrong kind of link
  await new Client(app).call(204, "POST", "/email/confirm", { token }); // may be opened on another device
  assert.equal((await ana.call(200, "GET", "/session")).user.emailVerified, true);
  await new Client(app).call(400, "POST", "/email/confirm", { token });
});

test("the confirmation can be sent again, and problems are reported", async () => {
  const ana = await signUp(app, "Ana");
  await waitForEmail(ana.email, /^Confirm/);
  await ana.call(429, "POST", "/email/send-confirmation");
  await later(ana.email);
  broken = true;
  await ana.call(503, "POST", "/email/send-confirmation");
  broken = false;
  await ana.call(204, "POST", "/email/send-confirmation"); // the failed attempt does not count
  await waitForEmail(ana.email, /^Confirm/, 2);
  await new Client(app).call(401, "POST", "/email/send-confirmation");
});

test("an email outage does not stop people signing up", async () => {
  broken = true;
  const ana = await signUp(app, "Ana");
  await ana.call(200, "GET", "/groups");
});
