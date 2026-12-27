export interface Balance { userId: number; cents: number }
export interface Transfer { from: number; to: number; cents: number }

/** The exact search is O(2^n * n), so larger groups use the greedy method alone. */
export const EXACT_LIMIT = 15;

/** Split an amount evenly; leftover cents go one each to the first people. */
export function splitEvenly(cents: number, people: number): number[] {
  if (people < 1) throw new Error("At least one person is required");
  const base = Math.floor(cents / people);
  const extra = cents % people;
  return Array.from({ length: people }, (_, i) => base + (i < extra ? 1 : 0));
}

/** Match the largest debtor with the largest creditor. At most n - 1 transfers. */
export function settleGreedy(balances: Balance[]): Transfer[] {
  const open = balances.filter((b) => b.cents !== 0).map((b) => ({ ...b }));
  const transfers: Transfer[] = [];
  while (open.length > 0) {
    open.sort((a, b) => a.cents - b.cents || a.userId - b.userId);
    const debtor = open[0]!;
    const creditor = open[open.length - 1]!;
    const cents = Math.min(-debtor.cents, creditor.cents);
    transfers.push({ from: debtor.userId, to: creditor.userId, cents });
    debtor.cents += cents;
    creditor.cents -= cents;
    for (let i = open.length - 1; i >= 0; i--) if (open[i]!.cents === 0) open.splice(i, 1);
  }
  return transfers;
}

/**
 * Settle all balances with the fewest possible transfers.
 *
 * A set of k people whose balances sum to zero settles in k - 1 transfers, so
 * the minimum is n minus the largest number of disjoint zero-sum subsets.
 * best[mask] is that number for the people in mask: drop each person in turn,
 * and add one whenever the mask itself sums to zero.
 */
export function settle(balances: Balance[]): Transfer[] {
  if (balances.reduce((sum, b) => sum + b.cents, 0) !== 0) {
    throw new Error("Balances must sum to zero");
  }
  const open = balances.filter((b) => b.cents !== 0);
  const n = open.length;
  if (n > EXACT_LIMIT) return settleGreedy(open);

  const size = 1 << n;
  const sum = new Float64Array(size);
  const best = new Uint8Array(size);
  const dropped = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask);
    sum[mask] = sum[mask & (mask - 1)]! + open[low]!.cents;
    let top = -1;
    for (let i = 0; i < n; i++) {
      if (!(mask & (1 << i))) continue;
      const count = best[mask ^ (1 << i)]!;
      if (count > top) { top = count; dropped[mask] = i; }
    }
    best[mask] = top + (sum[mask] === 0 ? 1 : 0);
  }

  // Walk back through the choices; each zero-sum mask closes one subset.
  const transfers: Transfer[] = [];
  let subset: Balance[] = [];
  for (let mask = size - 1; mask > 0; mask ^= 1 << dropped[mask]!) {
    if (sum[mask] === 0 && subset.length > 0) {
      transfers.push(...settleGreedy(subset));
      subset = [];
    }
    subset.push(open[dropped[mask]!]!);
  }
  transfers.push(...settleGreedy(subset));
  return transfers;
}
