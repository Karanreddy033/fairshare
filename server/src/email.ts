import { setTimeout as sleep } from "node:timers/promises";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type SendEmail = (message: EmailMessage) => Promise<void>;

interface BrevoOptions {
  apiKey: string;
  from: string;
  /** Tests point this at a stand-in. */
  apiUrl: string;
}

const TIMEOUT_MS = 10_000;
const RETRY_AFTER_MS = 500;

/** Sends over HTTPS because hosts such as Render block the usual email ports. */
export function createBrevoSender({ apiKey, from, apiUrl }: BrevoOptions): SendEmail {
  const attempt = async ({ to, subject, text, html }: EmailMessage) => {
    const res = await fetch(new URL("/v3/smtp/email", apiUrl), {
      method: "POST",
      headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "FairShare", email: from },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
    if (res.ok) return;
    // Error text can quote the recipient, so only sign-in problems are logged in full.
    const detail = res.status === 401 ? `${body.code}: ${body.message}` : body.code;
    throw new EmailError(`Brevo answered ${res.status} (${detail ?? "no details"})`, res.status >= 500);
  };

  return async (message) => {
    try {
      await attempt(message);
    } catch (error) {
      if (error instanceof EmailError && !error.temporary) throw error;
      await sleep(RETRY_AFTER_MS);
      await attempt(message);
    }
  };
}

class EmailError extends Error {
  readonly temporary: boolean;
  constructor(message: string, temporary: boolean) {
    super(message);
    this.temporary = temporary;
  }
}

/**
 * The emails themselves. None of them include text typed by a user, such as a
 * name, because that would let strangers send their own words from our address.
 */
export const emails = {
  confirm: (to: string, link: string) =>
    compose(to, "Confirm your email address", {
      intro: "Confirm this address, so you can get back into FairShare if you forget your password.",
      action: { label: "Confirm email address", link },
      outro: "The link works for 24 hours. If you did not create a FairShare account, ignore this email.",
    }),
  reset: (to: string, link: string) =>
    compose(to, "Reset your FairShare password", {
      intro: "Someone asked to reset the password for this FairShare account.",
      action: { label: "Choose a new password", link },
      outro:
        "The link works once, for one hour. If this was not you, ignore this email. Your password stays the same.",
    }),
  passwordChanged: (to: string, link: string) =>
    compose(to, "Your FairShare password was changed", {
      intro: "The password for this FairShare account was just changed, and other devices were signed out.",
      action: { label: "Reset your password", link },
      outro: "If this was you, there is nothing to do. If it was not, reset your password now.",
    }),
};

interface Content {
  intro: string;
  action: { label: string; link: string };
  outro: string;
}

function compose(to: string, subject: string, { intro, action, outro }: Content): EmailMessage {
  return {
    to,
    subject,
    text: `${intro}\n\n${action.label}:\n${action.link}\n\n${outro}\n`,
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#f3f6f4;color:#14211c;font:16px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif">
    <div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border-radius:14px">
      <p style="margin:0 0 24px;font-weight:700;color:#0b5a4a">FairShare</p>
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.25">${subject}</h1>
      <p style="margin:0 0 24px">${intro}</p>
      <p style="margin:0 0 24px"><a href="${action.link}" style="display:inline-block;padding:12px 20px;background:#0b5a4a;color:#ffffff;border-radius:10px;font-weight:600;text-decoration:none">${action.label}</a></p>
      <p style="margin:0;font-size:14px;color:#52645d">${outro}</p>
    </div>
  </body>
</html>`,
  };
}
