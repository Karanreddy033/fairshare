import { type ActivityItem, type Group, toDecimal } from "@fairshare/shared";

/** One row per entry, with a column for how it changed each person's balance. */
export function toCsv(group: Group, items: ActivityItem[]): string {
  const names = new Map(group.members.map((member) => [member.id, member.name]));
  const name = (id: number) => names.get(id) ?? "";
  const header = ["Date", "Type", "Description", "Paid by", "Amount", "Currency", ...names.values()];
  const rows = items.map((item) => {
    const change = new Map<number, number>();
    const add = (id: number, cents: number) => change.set(id, (change.get(id) ?? 0) + cents);
    if (item.kind === "expense") {
      add(item.paidBy, item.amountCents);
      for (const share of item.shares) add(share.userId, -share.cents);
    } else {
      add(item.from, item.amountCents);
      add(item.to, -item.amountCents);
    }
    return [
      ...(item.kind === "expense"
        ? [item.spentOn, "Expense", text(item.description), text(name(item.paidBy))]
        : [item.paidOn, "Payment", text(`Payment to ${name(item.to)}`), text(name(item.from))]),
      toDecimal(item.amountCents, group.currency),
      group.currency,
      ...group.members.map((member) => toDecimal(change.get(member.id) ?? 0, group.currency)),
    ];
  });
  // The byte order mark makes Excel read accented names correctly.
  return `\uFEFF${[header.map(text), ...rows].map((row) => row.map(quote).join(",")).join("\r\n")}\r\n`;
}

/** Spreadsheets run cells that start like a formula, so text gets a leading apostrophe. */
const text = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
const quote = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
