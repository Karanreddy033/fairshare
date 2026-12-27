import type { Session, User } from "@fairshare/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import type pg from "pg";
import { hashPassword, verifyPassword } from "../auth.ts";
import { transaction } from "../db.ts";
import { type EmailLinks, redeem } from "../email-links.ts";
import { HttpError } from "../errors.ts";
import { type Sessions, USER_COLUMNS } from "../sessions.ts";
import {
  ConfirmEmail,
  ForgotPassword,
  Login,
  PasswordChange,
  Profile,
  Register,
  ResetPassword,
} from "../validation.ts";

export interface Limits {
  /** Failed password attempts per address in 15 minutes. */
  passwords: number;
  /** New accounts per address in an hour. */
  accounts: number;
  /** Requests that send an email, per address in an hour. */
  emails: number;
}

const MINUTE = 60_000;

const DEFAULT_LIMITS: Limits = { passwords: 20, accounts: 30, emails: 10 };

export function accountRoutes(
  pool: pg.Pool,
  sessions: Sessions,
  links: EmailLinks | undefined,
  limits: Limits = DEFAULT_LIMITS,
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
  const emailLimit = limiter(60 * MINUTE, limits.emails, false);
  const requireEmail = () => {
    if (!links) throw new HttpError(503, "This site cannot send email yet");
    return links;
  };

  router.get("/session", async (req, res) => {
    const session: Session = { user: await sessions.find(req), emailEnabled: links !== undefined };
    res.json(session);
  });

  router.post("/register", accountLimit, async (req, res) => {
    const { email, name, password } = Register.parse(req.body);
    const { rows } = await pool.query<User>(
      `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING ${USER_COLUMNS}`,
      [email, name, await hashPassword(password)],
    );
    if (!rows[0]) throw new HttpError(409, "That email already has an account. Sign in instead.");
    await sessions.start(res, rows[0].id);
    links?.inBackground(links.sendLink(rows[0], "confirm"));
    res.status(201).json(rows[0]);
  });

  router.post("/login", passwordLimit, async (req, res) => {
    const { email, password } = Login.parse(req.body);
    const { rows } = await pool.query<User & { password_hash: string }>(
      `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`,
      [email],
    );
    const row = rows[0];
    if (!(await verifyPassword(password, row?.password_hash)) || !row) {
      throw new HttpError(401, "Wrong email or password");
    }
    await sessions.start(res, row.id);
    const { password_hash: _, ...user } = row;
    res.json(user);
  });

  router.post("/logout", async (req, res) => {
    await sessions.end(req, res);
    res.status(204).end();
  });

  router.patch("/account", sessions.requireUser, async (req, res) => {
    const { name } = Profile.parse(req.body);
    await pool.query("UPDATE users SET name = $1 WHERE id = $2", [name, res.locals.user.id]);
    res.json({ ...res.locals.user, name });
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
    links?.inBackground(links.passwordChanged(res.locals.user));
    res.status(204).end();
  });

  /**
   * Always gives the same answer at the same speed, so it cannot be used to
   * find out who has an account. The real work happens after the response.
   */
  router.post("/password/forgot", emailLimit, (req, res) => {
    const email = requireEmail();
    const address = ForgotPassword.parse(req.body).email;
    res.status(202).json({ ok: true });
    email.inBackground(
      pool
        .query<User>(`SELECT ${USER_COLUMNS} FROM users WHERE email = $1`, [address])
        .then(({ rows }) => rows[0] && email.sendLink(rows[0], "reset")),
    );
  });

  /** Opening the link proves the address is theirs, so this confirms it too. */
  router.post("/password/reset", passwordLimit, async (req, res) => {
    const { token, password } = ResetPassword.parse(req.body);
    const passwordHash = await hashPassword(password);
    const user = await transaction(pool, async (db) => {
      const userId = await redeem(db, token, "reset");
      if (!userId) throw new HttpError(400, "This link has expired or was already used. Ask for a new one.");
      await db.query("UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [
        userId,
      ]);
      await sessions.endAll(userId, db);
      const { rows } = await db.query<User>(
        `UPDATE users SET password_hash = $1, email_verified_at = coalesce(email_verified_at, now())
         WHERE id = $2 RETURNING ${USER_COLUMNS}`,
        [passwordHash, userId],
      );
      return rows[0] as User;
    });
    await sessions.start(res, user.id);
    links?.inBackground(links.passwordChanged(user));
    res.json(user);
  });

  router.post("/email/send-confirmation", sessions.requireUser, emailLimit, async (_req, res) => {
    const email = requireEmail();
    const sent = await email.sendLink(res.locals.user, "confirm").catch((error: Error) => {
      console.error("Email not sent:", error.message);
      throw new HttpError(503, "The email could not be sent. Please try again later.");
    });
    if (!sent)
      throw new HttpError(429, "We already sent you a link. Check your spam folder, or try again later.");
    res.status(204).end();
  });

  router.post("/email/confirm", passwordLimit, async (req, res) => {
    const userId = await redeem(pool, ConfirmEmail.parse(req.body).token, "confirm");
    if (!userId) throw new HttpError(400, "This link has expired or was already used.");
    await pool.query(
      "UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1",
      [userId],
    );
    res.status(204).end();
  });

  return router;
}
