import type { GroupSummary, Invite } from "@fairshare/shared";
import { Router } from "express";
import type pg from "pg";
import { newInviteCode } from "../auth.ts";
import { transaction } from "../db.ts";
import { HttpError } from "../errors.ts";
import { announce, changeGroup, loadGroup } from "../groups.ts";
import type { Sessions } from "../sessions.ts";
import { id, inviteCode, MAX_MEMBERS, NewGroup, RenameGroup } from "../validation.ts";

const activeNames = `(SELECT json_agg(u.name ORDER BY u.id) FROM group_members m JOIN users u ON u.id = m.user_id
  WHERE m.group_id = g.id AND m.left_at IS NULL)`;

export function groupRoutes(pool: pg.Pool, sessions: Sessions) {
  const router = Router();
  router.use(["/groups", "/invites"], sessions.requireUser);

  router.get("/groups", async (_req, res) => {
    const { rows } = await pool.query<GroupSummary>(
      `SELECT g.id, g.name, g.currency, ${activeNames} AS members, coalesce(b.cents, 0)::float8 AS "balanceCents"
       FROM group_members mine
       JOIN groups g ON g.id = mine.group_id
       LEFT JOIN balances b ON b.group_id = g.id AND b.user_id = mine.user_id
       WHERE mine.user_id = $1 AND mine.left_at IS NULL ORDER BY g.id DESC`,
      [res.locals.user.id],
    );
    res.json(rows);
  });

  router.post("/groups", async (req, res) => {
    const { name, currency } = NewGroup.parse(req.body);
    const groupId = await transaction(pool, async (db) => {
      const { rows } = await db.query<{ id: number }>(
        "INSERT INTO groups (name, currency, invite_code) VALUES ($1, $2, $3) RETURNING id",
        [name, currency, newInviteCode()],
      );
      const created = rows[0]?.id as number;
      await db.query("INSERT INTO group_members VALUES ($1, $2)", [created, res.locals.user.id]);
      return created;
    });
    res.status(201).json({ id: groupId });
  });

  router.get("/invites/:code", async (req, res) => {
    const { rows } = await pool.query<Invite>(
      `SELECT g.id, g.name, ${activeNames} AS members, EXISTS (
         SELECT FROM group_members WHERE group_id = g.id AND user_id = $2 AND left_at IS NULL) AS joined
       FROM groups g WHERE g.invite_code = $1`,
      [inviteCode.parse(req.params.code), res.locals.user.id],
    );
    if (!rows[0]) throw new HttpError(404, "This invite link is no longer valid. Ask for a new one.");
    res.json(rows[0]);
  });

  router.post("/invites/:code", async (req, res) => {
    const groupId = await transaction(pool, async (db) => {
      const { rows } = await db.query<{ id: number }>(
        "SELECT id FROM groups WHERE invite_code = $1 FOR UPDATE",
        [inviteCode.parse(req.params.code)],
      );
      const target = rows[0]?.id;
      if (!target) throw new HttpError(404, "This invite link is no longer valid. Ask for a new one.");
      const { rowCount } = await db.query(
        `INSERT INTO group_members VALUES ($1, $2)
         ON CONFLICT (group_id, user_id) DO UPDATE SET left_at = NULL WHERE group_members.left_at IS NOT NULL`,
        [target, res.locals.user.id],
      );
      if (rowCount) {
        const { rows: size } = await db.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM group_members WHERE group_id = $1",
          [target],
        );
        if ((size[0]?.count ?? 0) > MAX_MEMBERS)
          throw new HttpError(409, `This group is full (${MAX_MEMBERS} people)`);
        await announce(db, target);
      }
      return target;
    });
    res.json({ id: groupId });
  });

  /** People outside a group get the same answer as for a missing one, so ids reveal nothing. */
  router.use("/groups/:groupId", async (req, res, next) => {
    const groupId = id.parse(req.params.groupId);
    const { rowCount } = await pool.query(
      "SELECT FROM group_members WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL",
      [groupId, res.locals.user.id],
    );
    if (!rowCount) throw new HttpError(404, "Group not found");
    next();
  });

  router.get("/groups/:groupId", async (req, res) => {
    res.json(await loadGroup(pool, id.parse(req.params.groupId)));
  });

  router.patch("/groups/:groupId", async (req, res) => {
    const { name } = RenameGroup.parse(req.body);
    const groupId = id.parse(req.params.groupId);
    await changeGroup(pool, { groupId, userId: res.locals.user.id }, (db) =>
      db.query("UPDATE groups SET name = $1 WHERE id = $2", [name, groupId]),
    );
    res.status(204).end();
  });

  /** Replace the invite code, so links shared earlier stop working. */
  router.post("/groups/:groupId/invite", async (req, res) => {
    const groupId = id.parse(req.params.groupId);
    await changeGroup(pool, { groupId, userId: res.locals.user.id }, (db) =>
      db.query("UPDATE groups SET invite_code = $1 WHERE id = $2", [newInviteCode(), groupId]),
    );
    res.status(204).end();
  });

  /** Leave a group. When the last person leaves, the group and its history are deleted. */
  router.post("/groups/:groupId/leave", async (req, res) => {
    const groupId = id.parse(req.params.groupId);
    const userId = res.locals.user.id;
    await changeGroup(pool, { groupId, userId }, async (db) => {
      const { rowCount: unsettled } = await db.query(
        "SELECT FROM balances WHERE group_id = $1 AND user_id = $2 AND cents <> 0",
        [groupId, userId],
      );
      if (unsettled) throw new HttpError(409, "Settle your balance before you leave the group");
      await db.query("UPDATE group_members SET left_at = now() WHERE group_id = $1 AND user_id = $2", [
        groupId,
        userId,
      ]);
      const { rowCount: remaining } = await db.query(
        "SELECT FROM group_members WHERE group_id = $1 AND left_at IS NULL LIMIT 1",
        [groupId],
      );
      if (!remaining) {
        await db.query("DELETE FROM payments WHERE group_id = $1", [groupId]);
        await db.query("DELETE FROM expenses WHERE group_id = $1", [groupId]);
        await db.query("DELETE FROM groups WHERE id = $1", [groupId]);
      }
    });
    res.status(204).end();
  });

  return router;
}
