import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";
import { z } from "zod";
import { hashPassword, hashToken, newToken, verifyPassword } from "./auth.js";
import { transaction, type Db } from "./db.js";
import { settle, splitEvenly } from "./settle.js";

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const SESSION_DAYS = 30;
const id = z.coerce.number().int().positive().max(2_147_483_647);
const cents = z.number().int().positive().max(100_000_000);
const text = (max: number) => z.string().trim().min(1).max(max);
const Login = z.object({ email: z.string().trim().toLowerCase().pipe(z.email().max(254)), password: z.string().min(8).max(200) });
const Register = Login.extend({ name: text(80) });
const NewGroup = z.object({ name: text(80) });
const Join = z.object({ inviteCode: text(40) });
const NewExpense = z.object({
  description: text(120),
  amountCents: cents,
  paidBy: id,
  participants: z.array(id).min(1).max(100).refine((p) => new Set(p).size === p.length, "Participants must be unique"),
});
const NewPayment = z.object({ from: id, to: id, amountCents: cents })
  .refine((p) => p.from !== p.to, "Payer and recipient must be different people");

interface User { id: number; name: string; email: string }

export function createApp(pool: pg.Pool, options: { secureCookies?: boolean } = {}) {
  const app = express();
  const cookie = { httpOnly: true, sameSite: "lax", secure: options.secureCookies ?? false, path: "/" } as const;
  app.disable("x-powered-by");
  app.use(express.json({ limit: "50kb" }));

  const readToken = (req: Request) => /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];

  async function startSession(res: Response, userId: number) {
    const token = newToken();
    await pool.query("DELETE FROM sessions WHERE expires_at < now()");
    await pool.query(
      "INSERT INTO sessions VALUES ($1, $2, now() + make_interval(days => $3))",
      [hashToken(token), userId, SESSION_DAYS],
    );
    res.cookie("session", token, { ...cookie, maxAge: SESSION_DAYS * 86_400_000 });
  }

  async function requireUser(req: Request, res: Response, next: NextFunction) {
    const token = readToken(req);
    const { rows } = token
      ? await pool.query<User>(
          "SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE token_hash = $1 AND expires_at > now()",
          [hashToken(token)])
      : { rows: [] };
    if (!rows[0]) throw new HttpError(401, "Please sign in");
    res.locals.user = rows[0];
    next();
  }
  const currentUser = (res: Response) => res.locals.user as User;

  /** Non-members get the same 404 as a missing group, so group ids reveal nothing. */
  async function requireMember(req: Request, res: Response, next: NextFunction) {
    const groupId = id.parse(req.params.groupId);
    const { rowCount } = await pool.query(
      "SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2", [groupId, currentUser(res).id]);
    if (!rowCount) throw new HttpError(404, "Group not found");
    res.locals.groupId = groupId;
    next();
  }

  app.get("/api/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  });

  app.post("/api/register", async (req, res) => {
    const { email, name, password } = Register.parse(req.body);
    const { rows } = await pool.query<User>(
      "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id, name, email",
      [email, name, await hashPassword(password)]);
    if (!rows[0]) throw new HttpError(409, "That email is already registered");
    await startSession(res, rows[0].id);
    res.status(201).json(rows[0]);
  });

  app.post("/api/login", async (req, res) => {
    const { email, password } = Login.parse(req.body);
    const { rows } = await pool.query<User & { password_hash: string }>("SELECT * FROM users WHERE email = $1", [email]);
    const user = rows[0];
    if (!user || !(await verifyPassword(password, user.password_hash))) throw new HttpError(401, "Wrong email or password");
    await startSession(res, user.id);
    res.json({ id: user.id, name: user.name, email: user.email });
  });

  app.post("/api/logout", async (req, res) => {
    const token = readToken(req);
    if (token) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
    res.clearCookie("session", cookie).status(204).end();
  });

  app.get("/api/me", requireUser, (_req, res) => { res.json(currentUser(res)); });

  app.get("/api/groups", requireUser, async (_req, res) => {
    const { rows } = await pool.query(
      "SELECT g.id, g.name FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = $1 ORDER BY g.id DESC",
      [currentUser(res).id]);
    res.json(rows);
  });

  app.post("/api/groups", requireUser, async (req, res) => {
    const { name } = NewGroup.parse(req.body);
    const group = await transaction(pool, async (db) => {
      const { rows } = await db.query(
        "INSERT INTO groups (name, invite_code) VALUES ($1, $2) RETURNING id, name", [name, randomBytes(9).toString("base64url")]);
      await db.query("INSERT INTO group_members VALUES ($1, $2)", [rows[0].id, currentUser(res).id]);
      return rows[0];
    });
    res.status(201).json(group);
  });

  app.post("/api/groups/join", requireUser, async (req, res) => {
    const { inviteCode } = Join.parse(req.body);
    const { rows } = await pool.query("SELECT id, name FROM groups WHERE invite_code = $1", [inviteCode]);
    if (!rows[0]) throw new HttpError(404, "Invite code not found");
    await pool.query("INSERT INTO group_members VALUES ($1, $2) ON CONFLICT DO NOTHING", [rows[0].id, currentUser(res).id]);
    res.json(rows[0]);
  });

  const group = express.Router({ mergeParams: true });
  app.use("/api/groups/:groupId", requireUser, requireMember, group);

  group.get("/", async (_req, res) => { res.json(await loadGroup(pool, res.locals.groupId)); });

  group.post("/expenses", async (req, res) => {
    const { description, amountCents, paidBy, participants } = NewExpense.parse(req.body);
    const groupId: number = res.locals.groupId;
    const people = [...participants].sort((a, b) => a - b);
    const expenseId = await transaction(pool, async (db) => {
      const { rows } = await db.query<{ id: number }>(
        "INSERT INTO expenses (group_id, paid_by, description, amount_cents) VALUES ($1, $2, $3, $4) RETURNING id",
        [groupId, paidBy, description, amountCents]);
      await db.query(
        "INSERT INTO expense_shares (expense_id, group_id, user_id, share_cents) SELECT $1, $2, * FROM unnest($3::int[], $4::int[])",
        [rows[0]!.id, groupId, people, splitEvenly(amountCents, people.length)]);
      return rows[0]!.id;
    });
    res.status(201).json({ id: expenseId });
  });

  group.delete("/expenses/:expenseId", async (req, res) => {
    const { rowCount } = await pool.query(
      "DELETE FROM expenses WHERE id = $1 AND group_id = $2", [id.parse(req.params.expenseId), res.locals.groupId]);
    if (!rowCount) throw new HttpError(404, "Expense not found");
    res.status(204).end();
  });

  group.post("/payments", async (req, res) => {
    const { from, to, amountCents } = NewPayment.parse(req.body);
    const { rows } = await pool.query(
      "INSERT INTO payments (group_id, from_user, to_user, amount_cents) VALUES ($1, $2, $3, $4) RETURNING id",
      [res.locals.groupId, from, to, amountCents]);
    res.status(201).json(rows[0]);
  });

  app.use("/api", () => { throw new HttpError(404, "Not found"); });

  const web = fileURLToPath(new URL("../../web/dist", import.meta.url));
  app.use(express.static(web));
  app.get("/{*path}", (_req, res) => { res.sendFile("index.html", { root: web }); });

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      return void res.status(400).json({ error: [issue?.path.join("."), issue?.message].filter(Boolean).join(": ") });
    }
    if ((error as { code?: string }).code === "23503") {
      return void res.status(400).json({ error: "Everyone involved must be a member of the group" });
    }
    const status = (error as { status?: number }).status ?? 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status >= 500 ? "Something went wrong" : (error as Error).message });
  });

  return app;
}

async function loadGroup(db: Db, groupId: number) {
  // One statement gives one snapshot, so balances always match the listed activity.
  const { rows } = await db.query(
    `SELECT g.id, g.name, g.invite_code AS "inviteCode",
       (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'balanceCents',
            (SELECT coalesce(sum(amount_cents), 0) FROM expenses WHERE group_id = g.id AND paid_by = u.id)
          - (SELECT coalesce(sum(share_cents), 0) FROM expense_shares WHERE group_id = g.id AND user_id = u.id)
          + (SELECT coalesce(sum(amount_cents), 0) FROM payments WHERE group_id = g.id AND from_user = u.id)
          - (SELECT coalesce(sum(amount_cents), 0) FROM payments WHERE group_id = g.id AND to_user = u.id)
        ) ORDER BY u.id) FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = g.id) AS members,
       (SELECT coalesce(json_agg(json_build_object('id', e.id, 'description', e.description, 'amountCents', e.amount_cents,
            'paidBy', e.paid_by, 'createdAt', e.created_at,
            'participants', (SELECT json_agg(user_id ORDER BY user_id) FROM expense_shares WHERE expense_id = e.id)
        ) ORDER BY e.id DESC), '[]') FROM expenses e WHERE e.group_id = g.id) AS expenses,
       (SELECT coalesce(json_agg(json_build_object('id', p.id, 'from', p.from_user, 'to', p.to_user,
            'amountCents', p.amount_cents, 'createdAt', p.created_at) ORDER BY p.id DESC), '[]')
          FROM payments p WHERE p.group_id = g.id) AS payments
     FROM groups g WHERE g.id = $1`, [groupId]);
  const group = rows[0] as { members: { id: number; balanceCents: number }[] };
  return { ...group, settlement: settle(group.members.map((m) => ({ userId: m.id, cents: m.balanceCents }))) };
}
