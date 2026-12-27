import type pg from "pg";
import { hashToken, newToken } from "./auth.ts";
import { type Db, transaction } from "./db.ts";
import { type EmailMessage, emails, type SendEmail } from "./email.ts";

export interface EmailOptions {
  send: SendEmail;
  /** The site's public address. Never taken from the request, which an attacker controls. */
  appUrl: string;
}

type Purpose = "confirm" | "reset";
interface Recipient {
  id: number;
  email: string;
}

const PAGES: Record<Purpose, string> = { confirm: "/confirm-email", reset: "/reset-password" };
const VALID_FOR: Record<Purpose, string> = { confirm: "24 hours", reset: "1 hour" };

/** Per account and kind of email, so nobody can use FairShare to flood an inbox. */
const MAX_PER_DAY = 5;

export type EmailLinks = ReturnType<typeof createEmailLinks>;

export function createEmailLinks(pool: pg.Pool, { send, appUrl }: EmailOptions) {
  /** Returns false when this account was sent enough of these for now. */
  async function sendLink(user: Recipient, purpose: Purpose): Promise<boolean> {
    const token = newToken();
    const allowed = await transaction(pool, async (db) => {
      await db.query("SELECT FROM users WHERE id = $1 FOR UPDATE", [user.id]); // one at a time per account
      await db.query("DELETE FROM email_tokens WHERE created_at < now() - interval '1 day'");
      const { rowCount } = await db.query(
        `INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at)
         SELECT $1, $2, $3, now() + $4::interval FROM (
           SELECT count(*) AS sent, max(created_at) AS latest FROM email_tokens WHERE user_id = $2 AND purpose = $3
         ) earlier
         WHERE sent < $5 AND (latest IS NULL OR latest < now() - interval '1 minute')`,
        [hashToken(token), user.id, purpose, VALID_FOR[purpose], MAX_PER_DAY],
      );
      return rowCount === 1;
    });
    if (!allowed) return false;
    // Browsers never send the part after # to a server, so the token stays out of logs along the way.
    const link = `${new URL(PAGES[purpose], appUrl)}#${token}`;
    try {
      await send(emails[purpose](user.email, link));
    } catch (error) {
      await pool.query("DELETE FROM email_tokens WHERE token_hash = $1", [hashToken(token)]);
      throw error;
    }
    return true;
  }

  return {
    sendLink,

    /** For emails the person is not waiting on. A failure is logged and never breaks the request. */
    inBackground(work: Promise<unknown>): void {
      work.catch((error: Error) => console.error("Email not sent:", error.message));
    },

    passwordChanged(user: Recipient): Promise<void> {
      const message: EmailMessage = emails.passwordChanged(
        user.email,
        String(new URL("/forgot-password", appUrl)),
      );
      return send(message);
    },
  };
}

/** Use up a link. Returns the account it belongs to, or null if it is wrong, expired or already used. */
export async function redeem(db: Db, token: string, purpose: Purpose): Promise<number | null> {
  const { rows } = await db.query<{ user_id: number }>(
    `UPDATE email_tokens SET used_at = now()
     WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now() RETURNING user_id`,
    [hashToken(token), purpose],
  );
  return rows[0]?.user_id ?? null;
}
