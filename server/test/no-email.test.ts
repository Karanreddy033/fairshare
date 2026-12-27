import assert from "node:assert/strict";
import { test } from "node:test";
import { Client, signUp, startApp } from "./helpers.ts";

const app = startApp();

test("without an email service, the app works and says what is missing", async () => {
  const ana = await signUp(app, "Ana");
  assert.equal((await ana.call(200, "GET", "/session")).emailEnabled, false);
  await new Client(app).call(503, "POST", "/password/forgot", { email: ana.email });
  await ana.call(503, "POST", "/email/send-confirmation");
});
