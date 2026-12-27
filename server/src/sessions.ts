import type { User } from "@fairshare/shared";
import type { CookieOptions, NextFunction, Request, Response } from "express";
import type pg from "pg";
import { hashToken, newToken } from "./auth.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";

declare global {
  namespace Express {
    interface Locals {
      user: User;
      requestId: string;
    }
  }
}

const SESSION_DAYS = 30;

/** The columns of a User, from the users table. */
export const USER_COLUMNS = `id, name, email, email_verified_at IS NOT NULL AS "emailVerified"`;

export type Sessions = ReturnType<typeof createSessions>;

export function createSessions(pool: pg.Pool, secure: boolean) {
  // Browsers only accept a __Host- cookie from this exact host over HTTPS.
  const cookieName = secure ? "__Host-session" : "session";
  const cookie: CookieOptions = { httpOnly: true, sameSite: "lax", secure, path: "/" };

  function readToken(req: Request): string | undefined {
    for (const pair of (req.headers.cookie ?? "").split(";")) {
      const [name, value] = pair.trim().split("=", 2);
      if (name === cookieName && value) return value;
    }
    return undefined;
  }

  async function find(req: Request): Promise<User | null> {
    const token = readToken(req);
    if (!token) return null;
    const { rows } = await pool.query<User>(
      `SELECT ${USER_COLUMNS} FROM sessions JOIN users ON users.id = user_id
       WHERE token_hash = $1 AND expires_at > now()`,
      [hashToken(token)],
    );
    return rows[0] ?? null;
  }

  return {
    find,

    async start(res: Response, userId: number): Promise<void> {
      const token = newToken();
      await pool.query("DELETE FROM sessions WHERE expires_at < now()");
      await pool.query("INSERT INTO sessions VALUES ($1, $2, now() + make_interval(days => $3))", [
        hashToken(token),
        userId,
        SESSION_DAYS,
      ]);
      res.cookie(cookieName, token, { ...cookie, maxAge: SESSION_DAYS * 86_400_000 });
    },

    async end(req: Request, res: Response): Promise<void> {
      const token = readToken(req);
      if (token) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
      res.clearCookie(cookieName, cookie);
    },

    async endAll(userId: number, db: Db = pool): Promise<void> {
      await db.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
    },

    async requireUser(req: Request, res: Response, next: NextFunction): Promise<void> {
      const user = await find(req);
      if (!user) throw new HttpError(401, "Please sign in");
      res.locals.user = user;
      next();
    },
  };
}
