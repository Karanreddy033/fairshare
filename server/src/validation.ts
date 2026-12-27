import { CURRENCIES, MAX_CENTS, SPLIT_MODES } from "@fairshare/shared";
import { z } from "zod";

export const MAX_MEMBERS = 50;

export const id = z.coerce.number().int().positive().max(2_147_483_647);
export const cents = z.number().int().positive().max(MAX_CENTS);
export const day = z.iso.date();
export const revision = z.number().int().nonnegative();
const text = (max: number) => z.string().trim().min(1).max(max);

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const password = z.string().min(8, "Use at least 8 characters").max(200);

export const Login = z.object({ email, password: z.string().max(200) });
export const Register = z.object({ email, password, name: text(80) });
export const Profile = z.object({ name: text(80) });
export const PasswordChange = z.object({ current: z.string().max(200), next: password });

const token = z.string().min(1).max(100);
export const ForgotPassword = z.object({ email });
export const ResetPassword = z.object({ token, password });
export const ConfirmEmail = z.object({ token });

export const NewGroup = z.object({ name: text(80), currency: z.enum(CURRENCIES) });
export const RenameGroup = z.object({ name: text(80) });
export const inviteCode = text(40);

const Expense = z
  .object({
    description: text(120),
    amountCents: cents,
    paidBy: id,
    spentOn: day,
    split: z.enum(SPLIT_MODES),
    parts: z
      .array(z.object({ userId: id, value: cents }))
      .min(1, "Choose at least one person")
      .max(MAX_MEMBERS)
      .refine(
        (parts) => new Set(parts.map((part) => part.userId)).size === parts.length,
        "Each person can appear once",
      ),
  })
  .refine(
    (e) => e.split !== "shares" || e.parts.every((part) => part.value <= 1000),
    "Shares can be at most 1000",
  );

export const NewExpense = Expense.safeExtend({ requestId: z.string().regex(/^[0-9a-f]{32}$/) });
export const EditExpense = Expense.safeExtend({ revision });
export type ExpenseFields = z.infer<typeof Expense>;

export const NewPayment = z
  .object({ from: id, to: id, amountCents: cents, paidOn: day, revision })
  .refine((payment) => payment.from !== payment.to, "Payer and recipient must be different people");
export const AtRevision = z.object({ revision });

/** Points just past the last item of a page: day, creation time, kind and id. */
export const Cursor = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d\|\d{4}-\d\d-\d\d[ T][\d:.]+[+-][\d:]+\|(expense|payment)\|\d{1,10}$/)
  .transform((cursor) => cursor.split("|"));
