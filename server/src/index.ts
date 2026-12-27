import { z } from "zod";
import { createApp } from "./app.ts";
import { createPool, migrate } from "./db.ts";
import { ChangeFeed } from "./events.ts";

const env = z
  .object({
    DATABASE_URL: z.string().min(1),
    PORT: z.coerce.number().int().default(3000),
    HTTPS: z.stringbool().default(false),
    TRUST_PROXY: z.coerce.number().int().nonnegative().default(0),
  })
  .parse(process.env);

const pool = createPool(env.DATABASE_URL);
await migrate(pool);
const feed = new ChangeFeed(env.DATABASE_URL);
await feed.start();

const app = createApp({
  pool,
  feed,
  secure: env.HTTPS,
  trustProxy: env.TRUST_PROXY,
  log: (entry) => console.log(JSON.stringify(entry)),
});
const server = app.listen(env.PORT, () => console.log(`FairShare is running on port ${env.PORT}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    server.close(() => void pool.end());
    await feed.stop();
  });
}
