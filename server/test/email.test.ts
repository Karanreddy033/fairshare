import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { after, beforeEach, test } from "node:test";
import { createBrevoSender, emails } from "../src/email.ts";

const received: { path: string; headers: IncomingHttpHeaders; body: Record<string, unknown> }[] = [];
let answers: { status: number; body: object }[] = [];
const server = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    received.push({ path: req.url ?? "", headers: req.headers, body: JSON.parse(raw) });
    const { status, body } = answers.shift() ?? { status: 201, body: { messageId: "1" } };
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
}).listen(0);
after(() => server.close());
beforeEach(() => {
  received.length = 0;
  answers = [];
});

const send = (message = emails.reset("ana@example.com", "https://example.com/reset-password#token")) =>
  createBrevoSender({
    apiKey: "secret-key",
    from: "hello@example.com",
    apiUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  })(message);

test("messages reach Brevo in the format it expects", async () => {
  await send();
  const [request] = received;
  assert.equal(request?.path, "/v3/smtp/email");
  assert.equal(request?.headers["api-key"], "secret-key");
  assert.deepEqual(request?.body.sender, { name: "FairShare", email: "hello@example.com" });
  assert.deepEqual(request?.body.to, [{ email: "ana@example.com" }]);
  for (const part of ["textContent", "htmlContent"]) {
    assert.match(String(request?.body[part]), /https:\/\/example\.com\/reset-password#token/);
  }
});

test("a brief outage is retried once", async () => {
  answers = [{ status: 502, body: {} }];
  await send();
  assert.equal(received.length, 2);
  answers = [
    { status: 500, body: {} },
    { status: 500, body: {} },
  ];
  await assert.rejects(send(), /Brevo answered 500/);
});

test("refusals are not retried, and errors keep addresses and keys private", async () => {
  answers = [{ status: 400, body: { code: "invalid_parameter", message: "ana@example.com is blocked" } }];
  await assert.rejects(send(), (error: Error) => {
    assert.match(error.message, /400 \(invalid_parameter\)/);
    return !/ana@example|secret-key/.test(String(error.stack));
  });
  answers = [{ status: 401, body: { code: "unauthorized", message: "unrecognised IP address" } }];
  await assert.rejects(send(), /unauthorized: unrecognised IP/);
  assert.equal(received.length, 2);
});
