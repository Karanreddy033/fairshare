import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SplitError } from "@fairshare/shared";
import compression from "compression";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import type pg from "pg";
import { z } from "zod";
import { createEmailLinks, type EmailOptions } from "./email-links.ts";
import { HttpError } from "./errors.ts";
import type { ChangeFeed } from "./events.ts";
import { accountRoutes, type Limits } from "./routes/account.ts";
import { groupRoutes } from "./routes/groups.ts";
import { ledgerRoutes } from "./routes/ledger.ts";
import { createSessions } from "./sessions.ts";

export interface AppOptions {
  pool: pg.Pool;
  feed: ChangeFeed;
  /** Set when served over HTTPS. Enables Secure cookies and HSTS. */
  secure?: boolean;
  /** How many proxies in front of the app may set X-Forwarded-For. */
  trustProxy?: number;
  limits?: Limits;
  /** Leave out to run without email. */
  email?: EmailOptions;
  log?: (entry: Record<string, unknown>) => void;
}

export function createApp(options: AppOptions) {
  const { pool, feed, secure = false, trustProxy = 0, limits, email, log = () => {} } = options;
  const app = express();
  const sessions = createSessions(pool, secure);
  app.set("trust proxy", trustProxy);

  app.use((req, res, next) => {
    const started = performance.now();
    res.locals.requestId = randomUUID();
    res.setHeader("x-request-id", res.locals.requestId);
    res.on("finish", () => {
      log({
        time: new Date().toISOString(),
        requestId: res.locals.requestId,
        method: req.method,
        // The pattern rather than the address, so invite codes stay out of the logs.
        route: req.route ? `${req.baseUrl}${req.route.path}` : "(static or unmatched)",
        status: res.statusCode,
        ms: Math.round(performance.now() - started),
      });
    });
    next();
  });

  app.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: secure ? [] : null } },
      strictTransportSecurity: secure,
    }),
  );

  // Cookies are SameSite=Lax. This also refuses writes from sibling subdomains.
  app.use("/api", (req, res, next) => {
    const site = req.headers["sec-fetch-site"];
    const isWrite = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    if (isWrite && site && site !== "same-origin" && site !== "none")
      throw new HttpError(403, "Cross-site request refused");
    res.setHeader("cache-control", "no-store");
    next();
  });
  app.use("/api", express.json({ limit: "50kb" }));

  app.get("/api/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  });
  app.use("/api", accountRoutes(pool, sessions, email && createEmailLinks(pool, email), limits));
  app.get("/api/events", sessions.requireUser, (_req, res) => feed.subscribe(res.locals.user.id, res));
  app.use("/api", groupRoutes(pool, sessions));
  app.use("/api/groups/:groupId", ledgerRoutes(pool));
  app.use("/api", () => {
    throw new HttpError(404, "Not found");
  });

  const web = fileURLToPath(new URL("../../web/dist", import.meta.url));
  app.use(compression());
  // Asset filenames contain a hash of their content, so browsers can keep them forever.
  app.use("/assets", express.static(`${web}/assets`, { immutable: true, maxAge: "1y", fallthrough: false }));
  app.use(express.static(web));
  app.get("/{*path}", (_req, res) => res.sendFile("index.html", { root: web }));

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    const { status, message } = describeError(error);
    if (status >= 500 && !(error instanceof HttpError)) console.error(res.locals.requestId, error);
    res.status(status).json({ error: message });
  });

  return app;
}

function describeError(error: unknown): { status: number; message: string } {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return { status: 400, message: [issue?.path.join("."), issue?.message].filter(Boolean).join(": ") };
  }
  if (error instanceof HttpError) return { status: error.status, message: error.message };
  if (error instanceof SplitError) return { status: 400, message: error.message };
  // Errors raised by Express and its body parser carry a status too.
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    return { status, message: (error as Error).message };
  }
  return { status: 500, message: "Something went wrong on our side. Please try again." };
}
