import { readdir, readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

export type Db = pg.Pool | pg.PoolClient;

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5_000, statement_timeout: 10_000 });
  // An idle connection can drop when the database restarts. The pool replaces it on the next query.
  pool.on("error", (error) => console.error("Idle database connection failed:", error.message));
  return pool;
}

/** Hosted databases may be asleep or restarting when the app starts, so give them time to answer. */
export async function waitForDatabase(pool: pg.Pool, attempts = 10, delayMs = 2_000): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query("SELECT 1");
      return;
    } catch (error) {
      if (attempt === attempts) throw error;
      console.log(
        `Waiting for the database: ${(error as Error).message || (error as { code?: string }).code}`,
      );
      await sleep(delayMs);
    }
  }
}

export async function transaction<T>(pool: pg.Pool, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch((rollbackError: Error) => {
      broken = rollbackError;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}

/** Apply new migrations in filename order. The lock keeps parallel starts safe. */
export async function migrate(pool: pg.Pool): Promise<void> {
  const dir = new URL("../migrations/", import.meta.url);
  const files = (await readdir(dir)).filter((file) => file.endsWith(".sql")).sort();
  await transaction(pool, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(727274)");
    await db.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)");
    const { rows } = await db.query<{ name: string }>("SELECT name FROM migrations");
    const done = new Set(rows.map((row) => row.name));
    for (const file of files) {
      if (done.has(file)) continue;
      await db.query(await readFile(new URL(file, dir), "utf8"));
      await db.query("INSERT INTO migrations VALUES ($1)", [file]);
    }
  });
}
