import { type Currency, currencyDigits, type Transfer } from "@fairshare/shared";

const formatters = new Map<Currency, Intl.NumberFormat>();

export function money(cents: number, currency: Currency): string {
  let formatter = formatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, { style: "currency", currency });
    formatters.set(currency, formatter);
  }
  return formatter.format(cents / 10 ** currencyDigits(currency));
}

/** Calendar days travel as YYYY-MM-DD and mean that day wherever you are. */
export function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

export function parseDay(day: string): Date {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

const list = new Intl.ListFormat("en", { type: "conjunction" });
export const joinNames = (names: string[]) => list.format(names);

export type NameOf = (id: number) => string;

/** "Ben pays you", "You pay Ben" or "Ben pays Priya". */
export function payPhrase({ from, to }: Pick<Transfer, "from" | "to">, me: number, nameOf: NameOf): string {
  if (from === me) return `You pay ${nameOf(to)}`;
  return `${nameOf(from)} pays ${to === me ? "you" : nameOf(to)}`;
}

export function paidPhrase({ from, to }: Pick<Transfer, "from" | "to">, me: number, nameOf: NameOf): string {
  return `${from === me ? "You" : nameOf(from)} paid ${to === me ? "you" : nameOf(to)}`;
}
