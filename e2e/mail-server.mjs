// Stands in for Brevo in tests: accepts emails and lists what each address received.
import { createServer } from "node:http";

const messages = [];
createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "POST" && url.pathname === "/v3/smtp/email") {
    messages.push(JSON.parse(Buffer.concat(await req.toArray()).toString()));
    return res.writeHead(201, { "content-type": "application/json" }).end('{"messageId":"test"}');
  }
  const to = url.searchParams.get("to");
  const found = messages.filter((message) => message.to[0].email === to);
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(found));
}).listen(8025);
