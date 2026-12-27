import type { User } from "@fairshare/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import type pg from "pg";
import { hashPassword, verifyPassword } from "../auth.ts";
import { HttpError } from "../errors.ts";
import type { Sessions } from "../sessions.ts";
import { Login, PasswordChange, Profile, Register } from "../validation.ts";

export interface Limits {
  /** Failed password attempts per address in 15 minutes. */
  passwords: number;
  /** New accounts per address in an hour. */
  accounts: number;
}

const MINUTE = 60_000;

export function accountRoutes(
  pool: pg.Pool,
  sessions: Sessions,
  limits: Limits = { passwords: 20, accounts: 30 },
) {
  const router = Router();
  const limiter = (windowMs: number, limit: number, skipSuccessfulRequests: boolean) =>
    rateLimit({
      windowMs,
      limit,
      skipSuccessfulRequests,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: () => {
        throw new HttpError(429, "Too many attempts. Please wait a while and try again.");
      },
    });
  const passwordLimit = limiter(15 * MINUTE, limits.passwords, true);
  const accountLimit = limiter(60 * MINUTE, limits.accounts, false);

  router.get("/session", async (req, res) => {
    res.json({ user: await sessions.find(req) });
  });

  router.post("/register", accountLimit, async (req, res) => {
    const { email, name, password } = Register.parse(req.body);
    const { rows } = await pool.query<User>(
      `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id, name, email`,
      [email, name, await hashPassword(password)],
    );
    if (!rows[0]) throw new HttpError(409, "That email already has an account. Sign in instead.");
    await sessions.start(res, rows[0].id);
    res.status(201).json(rows[0]);
  });

  router.post("/login", passwordLimit, async (req, res) => {
    const { email, password } = Login.parse(req.body);
    const { rows } = await pool.query<User & { password_hash: string }>(
      "SELECT id, name, email, password_hash FROM users WHERE email = $1",
      [email],
    );
    const user = rows[0];
    if (!(await verifyPassword(password, user?.password_hash)) || !user) {
      throw new HttpError(401, "Wrong email or password");
    }
    await sessions.start(res, user.id);
    res.json({ id: user.id, name: user.name, email: user.email });
  });

  router.post("/logout", async (req, res) => {
    await sessions.end(req, res);
    res.status(204).end();
  });

  router.patch("/account", sessions.requireUser, async (req, res) => {
    const { name } = Profile.parse(req.body);
    const { id, email } = res.locals.user;
    await pool.query("UPDATE users SET name = $1 WHERE id = $2", [name, id]);
    res.json({ id, name, email });
  });

  /** Changing the password signs out every other device. */
  router.post("/account/password", sessions.requireUser, passwordLimit, async (req, res) => {
    const { current, next } = PasswordChange.parse(req.body);
    const { id } = res.locals.user;
    const { rows } = await pool.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [id],
    );
    if (!(await verifyPassword(current, rows[0]?.password_hash))) {
      throw new HttpError(400, "Your current password is not right");
    }
    await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [await hashPassword(next), id]);
    await sessions.endAll(id);
    await sessions.start(res, id);
    res.status(204).end();
  });

  return router;
}
