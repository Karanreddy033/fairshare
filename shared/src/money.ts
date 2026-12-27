/**
 * Every amount in the app is an integer in the currency's smallest unit (cents,
 * paise, or whole yen). Names say "cents" for all of them.
 */
export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "CAD", "AUD", "SGD", "AED", "JPY"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const MAX_CENTS = 100_000_000;

/** Decimal places per currency, worked out once because creating a formatter is slow. */
const digitsOf = Object.fromEntries(
  CURRENCIES.map((currency) => [
    currency,
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2,
  ]),
) as Record<Currency, number>;

export const currencyDigits = (currency: Currency) => digitsOf[currency];

/** Plain decimal text, such as "12.50", for form fields and exports. */
export function toDecimal(cents: number, currency: Currency): string {
  const digits = currencyDigits(currency);
  const text = String(Math.abs(cents)).padStart(digits + 1, "0");
  const whole = text.slice(0, text.length - digits);
  return `${cents < 0 ? "-" : ""}${whole}${digits > 0 ? `.${text.slice(-digits)}` : ""}`;
}

/**
 * Read an amount someone typed, without floating point. Accepts "12", "12.5",
 * "1,234.50" and "1,00,000". Returns null for anything ambiguous, such as "12,50".
 */
export function parseAmount(input: string, currency: Currency): number | null {
  const match = /^(\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.(\d+))?$/.exec(input.trim());
  if (!match) return null;
  const digits = currencyDigits(currency);
  const fraction = match[2] ?? "";
  if (fraction.length > digits) return null;
  const cents = Number(match[1]?.replaceAll(",", "") + fraction.padEnd(digits, "0"));
  return cents <= MAX_CENTS ? cents : null;
}
