export const SPLIT_MODES = ["even", "shares", "exact"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

/** value is ignored for "even", a weight for "shares", and an amount for "exact". */
export interface SplitPart {
  userId: number;
  value: number;
}

export interface Share {
  userId: number;
  cents: number;
}

export class SplitError extends Error {}

/**
 * Divide an amount in proportion to the weights, using the largest remainder
 * method, so the parts always add up to the total.
 *
 * With equal weights every remainder ties. Always breaking ties from the front
 * would charge the same person the spare cent every time, so the starting point
 * moves with the amount.
 */
export function allocate(cents: number, weights: number[]): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) throw new SplitError("Choose at least one person");
  const count = weights.length;
  const start = Math.floor(cents / total) % count;
  const parts = weights.map((weight, index) => ({
    index,
    cents: Math.floor((cents * weight) / total),
    remainder: (cents * weight) % total,
    turn: (index - start + count) % count,
  }));
  const spare = cents - parts.reduce((sum, part) => sum + part.cents, 0);
  for (const part of parts.toSorted((a, b) => b.remainder - a.remainder || a.turn - b.turn).slice(0, spare)) {
    part.cents++;
  }
  return parts.map((part) => part.cents);
}

/** What each person owes. The interface uses this for its preview and the API for the real thing. */
export function computeShares(mode: SplitMode, cents: number, parts: SplitPart[]): Share[] {
  const sorted = parts.toSorted((a, b) => a.userId - b.userId);
  if (mode === "exact") {
    if (sorted.reduce((sum, part) => sum + part.value, 0) !== cents) {
      throw new SplitError("The amounts must add up to the total");
    }
    return sorted.map((part) => ({ userId: part.userId, cents: part.value }));
  }
  const amounts = allocate(
    cents,
    sorted.map((part) => (mode === "even" ? 1 : part.value)),
  );
  return sorted.map((part, index) => ({ userId: part.userId, cents: amounts[index] ?? 0 }));
}
