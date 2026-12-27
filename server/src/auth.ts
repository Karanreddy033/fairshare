import {
  createHash,
  randomBytes,
  type ScryptOptions,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify<string, Buffer, number, ScryptOptions, Buffer>(scryptCallback);

// OWASP's scrypt settings for 32 MiB of memory per hash.
const COST = { N: 2 ** 15, r: 8, p: 3 };

function derive(password: string, salt: Buffer, N: number, p: number): Promise<Buffer> {
  return scrypt(password, salt, 64, { N, r: COST.r, p, maxmem: 64 * 1024 * 1024 });
}

/** The cost is stored with each hash, so it can be raised later without breaking old passwords. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST.N, COST.p);
  return [salt.toString("hex"), key.toString("hex"), COST.N, COST.p].join(":");
}

const decoy = hashPassword(randomBytes(16).toString("hex"));

/** Without a stored hash this still does the work, so timing does not reveal which emails exist. */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  // Hashes from version 1 have no cost fields and used Node's defaults.
  const [salt = "", key = "", N = "16384", p = "1"] = (stored ?? (await decoy)).split(":");
  const expected = Buffer.from(key, "hex");
  const actual = await derive(password, Buffer.from(salt, "hex"), Number(N), Number(p));
  return timingSafeEqual(actual, expected) && stored !== undefined;
}

export const newToken = () => randomBytes(32).toString("base64url");
export const newInviteCode = () => randomBytes(9).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
