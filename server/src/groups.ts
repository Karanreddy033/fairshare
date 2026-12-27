import type { Group, Member } from "@fairshare/shared";
import type pg from "pg";
import { type Db, transaction } from "./db.ts";
import { HttpError } from "./errors.ts";
import { settle } from "./settle.ts";

interface Change {
  groupId: number;
  userId: number;
  /** The revision the person was looking at. Give it when acting on stale numbers would do harm. */
  revision?: number;
}

/**
 * Run a change to a group. Locking the group's row puts changes in a queue, so
 * two people acting at once cannot both settle the same debt.
 */
export function changeGroup<T>(
  pool: pg.Pool,
  { groupId, userId, revision }: Change,
  work: (db: pg.PoolClient) => Promise<T>,
): Promise<T> {
  return transaction(pool, async (db) => {
    const { rows } = await db.query<{ revision: number }>(
      `SELECT revision FROM groups WHERE id = $1 AND EXISTS (
         SELECT FROM group_members WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL
       ) FOR UPDATE`,
      [groupId, userId],
    );
    if (!rows[0]) throw new HttpError(404, "Group not found");
    if (revision !== undefined && revision !== rows[0].revision) {
      throw new HttpError(409, "Someone just changed this group. Check the latest numbers and try again.");
    }
    const result = await work(db);
    await announce(db, groupId);
    return result;
  });
}

/** Bump the revision and tell every open browser. Delivered only if the transaction commits. */
export async function announce(db: Db, groupId: number): Promise<void> {
  await db.query("UPDATE groups SET revision = revision + 1 WHERE id = $1", [groupId]);
  await db.query(
    `SELECT pg_notify('group_changed', json_build_object('groupId', group_id, 'userIds', json_agg(user_id))::text)
     FROM group_members WHERE group_id = $1 GROUP BY group_id`,
    [groupId],
  );
}

/** Changing the share of someone who left would reopen a balance they cannot see. */
export async function requireActive(db: Db, groupId: number, userIds: number[]): Promise<void> {
  const ids = [...new Set(userIds)];
  const { rows } = await db.query<{ name: string; left_at: Date | null }>(
    "SELECT u.name, m.left_at FROM group_members m JOIN users u ON u.id = m.user_id WHERE group_id = $1 AND user_id = ANY($2)",
    [groupId, ids],
  );
  if (rows.length !== ids.length) throw new HttpError(400, "Everyone involved must be a member of the group");
  const left = rows.find((row) => row.left_at);
  if (left)
    throw new HttpError(409, `${left.name} has left the group. They need to rejoin before this can change.`);
}

export async function loadGroup(db: Db, groupId: number): Promise<Group> {
  // One statement reads one snapshot, so the balances always match the revision.
  const { rows } = await db.query<Omit<Group, "settlement">>(
    `SELECT g.id, g.name, g.currency, g.invite_code AS "inviteCode", g.revision,
       (SELECT json_agg(json_build_object(
          'id', u.id, 'name', u.name, 'active', m.left_at IS NULL, 'balanceCents', coalesce(b.cents, 0)) ORDER BY u.id)
        FROM group_members m
        JOIN users u ON u.id = m.user_id
        LEFT JOIN balances b ON b.group_id = m.group_id AND b.user_id = m.user_id
        WHERE m.group_id = g.id) AS members
     FROM groups g WHERE g.id = $1`,
    [groupId],
  );
  const group = rows[0];
  if (!group) throw new HttpError(404, "Group not found");
  const balances = group.members.map((member: Member) => ({ userId: member.id, cents: member.balanceCents }));
  return { ...group, settlement: settle(balances) };
}
