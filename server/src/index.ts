import { createApp } from "./app.js";
import { createPool, migrate } from "./db.js";

const { DATABASE_URL, PORT = "3000", COOKIE_SECURE } = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL is required");

const pool = createPool(DATABASE_URL);
await migrate(pool);
const server = createApp(pool, { secureCookies: COOKIE_SECURE === "true" }).listen(Number(PORT), () => {
  console.log(`FairShare is running on port ${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => void pool.end());
    server.closeIdleConnections();
  });
}
