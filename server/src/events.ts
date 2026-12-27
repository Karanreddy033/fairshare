import type { Response } from "express";
import pg from "pg";

const HEARTBEAT_MS = 25_000;
/** Streams end after a while so the browser reconnects and its session is checked again. */
const MAX_STREAM_MS = 10 * 60_000;
const RETRY_MS = 1_000;

interface Change {
  groupId: number;
  userIds: number[];
}

/**
 * Tells open browsers which group changed. PostgreSQL delivers each change to
 * every server process, so this keeps working with more than one instance. Events
 * only say what to refetch; the data itself always goes through the normal checks.
 */
export class ChangeFeed {
  readonly #connectionString: string;
  readonly #streams = new Map<Response, number>();
  #client: pg.Client | undefined;
  #stopped = false;

  constructor(connectionString: string) {
    this.#connectionString = connectionString;
  }

  async start(): Promise<void> {
    const client = new pg.Client({ connectionString: this.#connectionString, keepAlive: true });
    client.on("error", () => {}); // "end" always follows and does the reconnecting
    client.on("notification", ({ payload }) => {
      if (payload) this.#publish(JSON.parse(payload) as Change);
    });
    await client.connect();
    await client.query("LISTEN group_changed");
    this.#client = client;
    client.once("end", () => this.#reconnect());
  }

  #reconnect(): void {
    if (this.#stopped) return;
    setTimeout(() => {
      if (this.#stopped) return;
      this.start().then(
        () => this.#closeStreams(), // browsers reconnect and refetch whatever they missed
        () => this.#reconnect(),
      );
    }, RETRY_MS).unref();
  }

  #publish({ groupId, userIds }: Change): void {
    const recipients = new Set(userIds);
    for (const [res, userId] of this.#streams) {
      if (recipients.has(userId)) res.write(`data: ${JSON.stringify({ groupId })}\n\n`);
    }
  }

  subscribe(userId: number, res: Response): void {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    });
    res.write("retry: 2000\n\n");
    this.#streams.set(res, userId);
    const heartbeat = setInterval(() => res.write(":\n\n"), HEARTBEAT_MS);
    const expiry = setTimeout(() => res.end(), MAX_STREAM_MS);
    res.on("close", () => {
      clearInterval(heartbeat);
      clearTimeout(expiry);
      this.#streams.delete(res);
    });
  }

  #closeStreams(): void {
    for (const res of this.#streams.keys()) res.end();
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    this.#closeStreams();
    await this.#client?.end();
  }
}
