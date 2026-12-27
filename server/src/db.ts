import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

export type Db = pg.Pool | pg.PoolClient;

export const createPool = (connectionString: string) => new pg.Pool({ connectionString });

export async function transaction<T>(pool: pg.Pool, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Apply new migrations in filename order. The lock keeps parallel starts safe. */
export async function migrate(pool: pg.Pool): Promise<void> {
  const dir = new URL("../migrations/", import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  await transaction(pool, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(727274)");
    await db.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)");
    const { rows } = await db.query<{ name: string }>("SELECT name FROM migrations");
    const done = new Set(rows.map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      await db.query(await readFile(new URL(file, dir), "utf8"));
      await db.query("INSERT INTO migrations VALUES ($1)", [file]);
    }
  });
}
