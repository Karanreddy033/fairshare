import { type ActivityItem, type ActivityPage, computeShares } from "@fairshare/shared";
import { Router } from "express";
import type pg from "pg";
import type { Db } from "../db.ts";
import { HttpError } from "../errors.ts";
import { toCsv } from "../export.ts";
import { changeGroup, loadGroup, requireActive } from "../groups.ts";
import {
  AtRevision,
  Cursor,
  EditExpense,
  type ExpenseFields,
  id,
  NewExpense,
  NewPayment,
} from "../validation.ts";

const PAGE_SIZE = 40;

/** Expenses and payments. Mounted below the membership check in groups.ts. */
export function ledgerRoutes(pool: pg.Pool) {
  const router = Router({ mergeParams: true });
  const groupIdOf = (req: { params: object }) => id.parse((req.params as { groupId: string }).groupId);

  router.get("/activity", async (req, res) => {
    const after = req.query.after === undefined ? undefined : Cursor.parse(req.query.after);
    res.json(await loadActivity(pool, groupIdOf(req), PAGE_SIZE, after));
  });

  router.get("/export.csv", async (req, res) => {
    const groupId = groupIdOf(req);
    const group = await loadGroup(pool, groupId);
    const { items } = await loadActivity(pool, groupId, null);
    const filename = `${
      group.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "group"
    }.csv`;
    res.attachment(filename).type("text/csv").send(toCsv(group, items.toReversed()));
  });

  router.post("/expenses", async (req, res) => {
    const { requestId, ...expense } = NewExpense.parse(req.body);
    const groupId = groupIdOf(req);
    const userId = res.locals.user.id;
    const expenseId = await changeGroup(pool, { groupId, userId }, async (db) => {
      const { rows: existing } = await db.query<{ id: number }>(
        "SELECT id FROM expenses WHERE group_id = $1 AND request_id = $2",
        [groupId, requestId],
      );
      if (existing[0]) return existing[0].id;
      await requireActive(db, groupId, [expense.paidBy, ...expense.parts.map((part) => part.userId)]);
      const { rows } = await db.query<{ id: number }>(
        `INSERT INTO expenses (group_id, paid_by, description, amount_cents, spent_on, split, created_by, request_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          groupId,
          expense.paidBy,
          expense.description,
          expense.amountCents,
          expense.spentOn,
          expense.split,
          userId,
          requestId,
        ],
      );
      const created = rows[0]?.id as number;
      await insertShares(db, groupId, created, expense);
      return created;
    });
    res.status(201).json({ id: expenseId });
  });

  router.put("/expenses/:expenseId", async (req, res) => {
    const { revision, ...expense } = EditExpense.parse(req.body);
    const groupId = groupIdOf(req);
    const expenseId = id.parse(req.params.expenseId);
    await changeGroup(pool, { groupId, userId: res.locals.user.id, revision }, async (db) => {
      await requireActive(db, groupId, [
        ...(await peopleIn(db, groupId, expenseId)),
        expense.paidBy,
        ...expense.parts.map((part) => part.userId),
      ]);
      await db.query(
        "UPDATE expenses SET paid_by = $2, description = $3, amount_cents = $4, spent_on = $5, split = $6 WHERE id = $1",
        [expenseId, expense.paidBy, expense.description, expense.amountCents, expense.spentOn, expense.split],
      );
      await db.query("DELETE FROM expense_shares WHERE expense_id = $1", [expenseId]);
      await insertShares(db, groupId, expenseId, expense);
    });
    res.status(204).end();
  });

  router.delete("/expenses/:expenseId", async (req, res) => {
    const { revision } = AtRevision.parse(req.body);
    const groupId = groupIdOf(req);
    const expenseId = id.parse(req.params.expenseId);
    await changeGroup(pool, { groupId, userId: res.locals.user.id, revision }, async (db) => {
      await requireActive(db, groupId, await peopleIn(db, groupId, expenseId));
      await db.query("DELETE FROM expenses WHERE id = $1", [expenseId]);
    });
    res.status(204).end();
  });

  router.post("/payments", async (req, res) => {
    const { from, to, amountCents, paidOn, revision } = NewPayment.parse(req.body);
    const groupId = groupIdOf(req);
    const userId = res.locals.user.id;
    const paymentId = await changeGroup(pool, { groupId, userId, revision }, async (db) => {
      await requireActive(db, groupId, [from, to]);
      const { rows } = await db.query<{ id: number }>(
        `INSERT INTO payments (group_id, from_user, to_user, amount_cents, paid_on, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [groupId, from, to, amountCents, paidOn, userId],
      );
      return rows[0]?.id;
    });
    res.status(201).json({ id: paymentId });
  });

  router.delete("/payments/:paymentId", async (req, res) => {
    const groupId = groupIdOf(req);
    const paymentId = id.parse(req.params.paymentId);
    await changeGroup(pool, { groupId, userId: res.locals.user.id }, async (db) => {
      const { rows } = await db.query<{ from_user: number; to_user: number }>(
        "DELETE FROM payments WHERE id = $1 AND group_id = $2 RETURNING from_user, to_user",
        [paymentId, groupId],
      );
      if (!rows[0]) throw new HttpError(404, "This payment was already removed");
      await requireActive(db, groupId, [rows[0].from_user, rows[0].to_user]);
    });
    res.status(204).end();
  });

  return router;
}

async function insertShares(
  db: Db,
  groupId: number,
  expenseId: number,
  expense: ExpenseFields,
): Promise<void> {
  const shares = computeShares(expense.split, expense.amountCents, expense.parts);
  const weights = new Map(
    expense.parts.map((part) => [part.userId, expense.split === "shares" ? part.value : 1]),
  );
  await db.query(
    `INSERT INTO expense_shares (expense_id, group_id, user_id, share_cents, weight)
     SELECT $1, $2, * FROM unnest($3::int[], $4::int[], $5::int[])`,
    [
      expenseId,
      groupId,
      shares.map((share) => share.userId),
      shares.map((share) => share.cents),
      shares.map((share) => weights.get(share.userId)),
    ],
  );
}

async function peopleIn(db: Db, groupId: number, expenseId: number): Promise<number[]> {
  const { rows } = await db.query<{ people: number[] }>(
    `SELECT array_append(array_agg(s.user_id), e.paid_by) AS people
     FROM expenses e JOIN expense_shares s ON s.expense_id = e.id
     WHERE e.id = $1 AND e.group_id = $2 GROUP BY e.id`,
    [expenseId, groupId],
  );
  if (!rows[0]) throw new HttpError(404, "This expense was already deleted");
  return rows[0].people;
}

/** Newest first. Picks the page before building each item, so long histories stay fast. */
async function loadActivity(
  db: Db,
  groupId: number,
  limit: number | null,
  after?: string[],
): Promise<ActivityPage> {
  const { rows } = await db.query<{ cursor: string; item: ActivityItem }>(
    `WITH page AS (
       SELECT * FROM (
         SELECT 'expense' AS kind, id, spent_on AS day, created_at FROM expenses WHERE group_id = $1
         UNION ALL SELECT 'payment', id, paid_on, created_at FROM payments WHERE group_id = $1
       ) entries
       WHERE $2::date IS NULL OR (day, created_at, kind, id) < ($2::date, $3::timestamptz, $4::text, $5::int)
       ORDER BY day DESC, created_at DESC, kind DESC, id DESC LIMIT $6
     )
     SELECT concat_ws('|', day, created_at, kind, id) AS cursor,
       CASE kind WHEN 'expense' THEN (
         SELECT json_build_object('kind', kind, 'id', e.id, 'description', description, 'amountCents', amount_cents,
           'paidBy', paid_by, 'spentOn', spent_on, 'split', split, 'createdBy', created_by,
           'shares', (SELECT json_agg(json_build_object('userId', user_id, 'cents', share_cents) ORDER BY user_id)
                      FROM expense_shares WHERE expense_id = e.id),
           'parts', (SELECT json_agg(json_build_object('userId', user_id, 'value',
                        CASE e.split WHEN 'exact' THEN share_cents ELSE weight END) ORDER BY user_id)
                     FROM expense_shares WHERE expense_id = e.id))
         FROM expenses e WHERE e.id = page.id
       ) ELSE (
         SELECT json_build_object('kind', kind, 'id', p.id, 'from', from_user, 'to', to_user,
           'amountCents', amount_cents, 'paidOn', paid_on, 'createdBy', created_by)
         FROM payments p WHERE p.id = page.id
       ) END AS item
     FROM page ORDER BY day DESC, created_at DESC, kind DESC, id DESC`,
    [groupId, ...(after ?? [null, null, null, null]), limit === null ? null : limit + 1],
  );
  const hasMore = limit !== null && rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return { items: page.map((row) => row.item), next: hasMore ? (page.at(-1)?.cursor ?? null) : null };
}
