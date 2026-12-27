import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createPool, migrate } from "../src/db.ts";
import { loadGroup } from "../src/groups.ts";

test("a version 1 database upgrades with its data intact", async () => {
  const url = process.env.DATABASE_URL ?? "";
  const name = `fairshare_upgrade_${process.pid}`;
  const target = new URL(url);
  target.pathname = `/${name}`;
  const admin = createPool(url);
  await admin.query(`CREATE DATABASE ${name}`);
  const pool = createPool(target.toString());
  try {
    await pool.query(await readFile(new URL("../migrations/001_init.sql", import.meta.url), "utf8"));
    await pool.query(`
      CREATE TABLE migrations (name text PRIMARY KEY);
      INSERT INTO migrations VALUES ('001_init.sql');
      INSERT INTO users (email, name, password_hash) VALUES ('a@example.com', 'Ana', 'x'), ('b@example.com', 'Ben', 'x');
      INSERT INTO groups (name, invite_code) VALUES ('Trip', 'code');
      INSERT INTO group_members VALUES (1, 1), (1, 2);
      INSERT INTO expenses (group_id, paid_by, description, amount_cents, created_at) VALUES (1, 1, 'Hotel', 1001, '2025-05-06T12:00Z');
      INSERT INTO expense_shares VALUES (1, 1, 1, 501), (1, 1, 2, 500);
      INSERT INTO payments (group_id, from_user, to_user, amount_cents) VALUES (1, 2, 1, 200);`);
    await migrate(pool);
    await migrate(pool);
    const group = await loadGroup(pool, 1);
    assert.deepEqual(
      group.members.map((m) => m.balanceCents),
      [300, -300],
    );
    assert.equal(group.currency, "USD");
    const { rows } = await pool.query("SELECT spent_on::text, split FROM expenses");
    assert.deepEqual(rows, [{ spent_on: "2025-05-06", split: "even" }]);
  } finally {
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  }
});
