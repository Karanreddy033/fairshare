import type { Currency } from "./money.ts";
import type { SplitMode, SplitPart } from "./split.ts";

export interface User {
  id: number;
  name: string;
  email: string;
  emailVerified: boolean;
}

export interface Session {
  user: User | null;
  /** False when no email service is set up. The interface then hides everything that needs one. */
  emailEnabled: boolean;
}

export interface GroupSummary {
  id: number;
  name: string;
  currency: Currency;
  members: string[];
  balanceCents: number;
}

export interface Member {
  id: number;
  name: string;
  /** False once someone has left. They stay listed because past expenses mention them. */
  active: boolean;
  /** Positive when the group owes them, negative when they owe the group. */
  balanceCents: number;
}

export interface Transfer {
  from: number;
  to: number;
  cents: number;
}

export interface Group {
  id: number;
  name: string;
  currency: Currency;
  inviteCode: string;
  /** Goes up with every change. Sent back with risky changes to detect stale screens. */
  revision: number;
  members: Member[];
  settlement: Transfer[];
}

export interface Invite {
  id: number;
  name: string;
  members: string[];
  joined: boolean;
}

export interface Expense {
  kind: "expense";
  id: number;
  description: string;
  amountCents: number;
  paidBy: number;
  spentOn: string;
  split: SplitMode;
  parts: SplitPart[];
  shares: { userId: number; cents: number }[];
  createdBy: number | null;
}

export interface Payment {
  kind: "payment";
  id: number;
  from: number;
  to: number;
  amountCents: number;
  paidOn: string;
  createdBy: number | null;
}

export type ActivityItem = Expense | Payment;

export interface ActivityPage {
  items: ActivityItem[];
  next: string | null;
}

export interface ExpenseInput {
  description: string;
  amountCents: number;
  paidBy: number;
  spentOn: string;
  split: SplitMode;
  parts: SplitPart[];
}
