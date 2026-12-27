export interface User { id: number; name: string; email: string }
export interface GroupSummary { id: number; name: string }
export interface Member { id: number; name: string; balanceCents: number }
export interface Expense {
  id: number; description: string; amountCents: number; paidBy: number; createdAt: string; participants: number[];
}
export interface Payment { id: number; from: number; to: number; amountCents: number; createdAt: string }
export interface Transfer { from: number; to: number; cents: number }
export interface Group extends GroupSummary {
  inviteCode: string; members: Member[]; expenses: Expense[]; payments: Payment[]; settlement: Transfer[];
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "Could not reach the server");
  return data as T;
}

const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (cents: number) => formatter.format(cents / 100);

/** Parse "12.5" to 1250 without floating point. Returns null if it is not a valid amount. */
export function parseCents(input: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}
