import { createApp } from "./app.ts";
import { readConfig } from "./config.ts";
import { createPool, migrate, waitForDatabase } from "./db.ts";
import { createBrevoSender } from "./email.ts";
import { ChangeFeed } from "./events.ts";

const env = loadConfig();

const pool = createPool(env.DATABASE_URL);
await waitForDatabase(pool);
await migrate(pool);
const feed = new ChangeFeed(env.DATABASE_URL);
await feed.start();

const app = createApp({
  pool,
  feed,
  secure: env.HTTPS,
  trustProxy: env.TRUST_PROXY,
  ...(env.email && { email: { send: createBrevoSender(env.email), appUrl: env.APP_URL } }),
  log: (entry) => console.log(JSON.stringify(entry)),
});
const server = app.listen(env.PORT, () =>
  console.log(`FairShare is running on port ${env.PORT}, ${env.email ? "with" : "without"} email`),
);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    server.close(() => void pool.end());
    await feed.stop();
  });
}

function loadConfig() {
  try {
    return readConfig(process.env);
  } catch (error) {
    console.error(`FairShare cannot start.\n${(error as Error).message}`);
    process.exit(1);
  }
}
