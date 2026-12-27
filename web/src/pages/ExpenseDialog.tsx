import {
  computeShares,
  type Expense,
  type ExpenseInput,
  type Group,
  parseAmount,
  SPLIT_MODES,
  type SplitMode,
  type SplitPart,
  toDecimal,
} from "@fairshare/shared";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, newRequestId, request } from "../api.ts";
import { Dialog } from "../components/Dialog.tsx";
import { useToast } from "../components/Toast.tsx";
import { ConfirmButton, ErrorText } from "../components/ui.tsx";
import { money, type NameOf, today } from "../format.ts";

const MODE_LABELS: Record<SplitMode, string> = {
  even: "Evenly",
  shares: "By shares",
  exact: "Exact amounts",
};

/** What was typed for each person in each mode, so switching modes loses nothing. */
type Entries = Record<SplitMode, Record<number, string>>;

interface Props {
  group: Group;
  me: number;
  nameOf: NameOf;
  expense?: Expense;
  onClose: () => void;
}

export function ExpenseDialog({ group, me, nameOf, expense, onClose }: Props) {
  const { currency } = group;
  const involved = new Set(expense ? [expense.paidBy, ...expense.parts.map((part) => part.userId)] : []);
  const people = group.members.filter((member) => member.active || involved.has(member.id));
  const departed = people.filter((member) => !member.active);

  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(expense ? toDecimal(expense.amountCents, currency) : "");
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? me);
  const [spentOn, setSpentOn] = useState(expense?.spentOn ?? today());
  const [mode, setMode] = useState<SplitMode>(expense?.split ?? "even");
  const [entries, setEntries] = useState<Entries>(() => {
    const included = (id: number) => (expense ? expense.parts.some((part) => part.userId === id) : true);
    const ones = Object.fromEntries(people.map(({ id }) => [id, included(id) ? "1" : "0"]));
    const start: Entries = { even: ones, shares: ones, exact: {} };
    if (expense && expense.split !== "even") {
      start[expense.split] = Object.fromEntries(
        expense.parts.map(({ userId, value }) => [
          userId,
          expense.split === "exact" ? toDecimal(value, currency) : String(value),
        ]),
      );
    }
    return start;
  });
  const [problem, setProblem] = useState<Error | null>(null);
  const [requestId] = useState(newRequestId);
  // The revision on screen when editing began. After a conflict, saving again means "yes, overwrite".
  const [openedAt, setOpenedAt] = useState<number | null>(group.revision);
  const revision = openedAt ?? group.revision;

  const total = parseAmount(amount, currency);
  const parts: SplitPart[] = people
    .map(({ id }) => {
      const typed = entries[mode][id]?.trim() || "0";
      const value =
        mode === "exact" ? parseAmount(typed, currency) : /^\d{1,4}$/.test(typed) ? Number(typed) : null;
      return { userId: id, value: value ?? Number.NaN };
    })
    .filter((part) => part.value !== 0);
  const shares = preview(mode, total, parts);

  const toast = useToast();
  const path = `/groups/${group.id}/expenses`;
  const onError = (error: Error) => {
    if (error instanceof ApiError && error.status === 409) setOpenedAt(null);
  };
  const save = useMutation({
    mutationFn: (input: ExpenseInput) =>
      expense
        ? request("PUT", `${path}/${expense.id}`, { ...input, revision })
        : request("POST", path, { ...input, requestId }),
    onSuccess: () => {
      toast({ message: expense ? "Expense updated" : `Added ${description.trim()}` });
      onClose();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => request("DELETE", `${path}/${expense?.id}`, { revision }),
    onSuccess: () => {
      toast({ message: `Deleted ${expense?.description}` });
      onClose();
    },
    onError,
  });
  const busy = save.isPending || remove.isPending;

  const submit = () => {
    setProblem(null);
    save.reset();
    remove.reset();
    try {
      if (!total) throw new Error(`Enter an amount such as ${toDecimal(1250, currency)}`);
      if (parts.some((part) => Number.isNaN(part.value) || (mode === "shares" && part.value > 1000))) {
        throw new Error(
          mode === "shares" ? "Shares must be whole numbers up to 1000" : "Check the amount for each person",
        );
      }
      computeShares(mode, total, parts); // throws if the split does not work out
      save.mutate({
        description: description.trim(),
        amountCents: total,
        paidBy,
        spentOn,
        split: mode,
        parts,
      });
    } catch (error) {
      setProblem(error as Error);
    }
  };
  const setEntry = (id: number, value: string) =>
    setEntries({ ...entries, [mode]: { ...entries[mode], [id]: value } });
  const label = (id: number) => (id === me ? "You" : nameOf(id));

  return (
    <Dialog title={expense ? "Edit expense" : "Add expense"} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label>
          What was it for?
          <input
            required
            maxLength={120}
            placeholder="Dinner"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <label>
          Amount in {currency}
          <input
            className="amount-input"
            required
            inputMode="decimal"
            autoComplete="off"
            placeholder={toDecimal(0, currency)}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <div className="pair">
          <label>
            Paid by
            <select value={paidBy} onChange={(event) => setPaidBy(Number(event.target.value))}>
              {people.map(({ id }) => (
                <option key={id} value={id}>
                  {label(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input
              type="date"
              required
              value={spentOn}
              onChange={(event) => setSpentOn(event.target.value)}
            />
          </label>
        </div>

        <fieldset className="modes">
          <legend>Split</legend>
          {SPLIT_MODES.map((option) => (
            <label key={option}>
              <input type="radio" name="mode" checked={mode === option} onChange={() => setMode(option)} />
              {MODE_LABELS[option]}
            </label>
          ))}
        </fieldset>
        <ul className="rows split">
          {people.map(({ id }) => {
            const share = shares?.get(id);
            const cost = share === undefined ? "–" : money(share, currency);
            return (
              <li key={id}>
                {mode === "even" ? (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={entries.even[id] === "1"}
                      onChange={(event) => setEntry(id, event.target.checked ? "1" : "0")}
                    />
                    <span className="grow">{label(id)}</span>
                    <span className="amount muted">{cost}</span>
                  </label>
                ) : (
                  <label className="check">
                    <span className="grow">{label(id)}</span>
                    {mode === "shares" && <span className="amount muted">{cost}</span>}
                    <input
                      className={mode}
                      inputMode={mode === "exact" ? "decimal" : "numeric"}
                      autoComplete="off"
                      placeholder={mode === "exact" ? toDecimal(0, currency) : "0"}
                      value={entries[mode][id] ?? ""}
                      onChange={(event) => setEntry(id, event.target.value)}
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
        {mode === "exact" && <Remaining total={total} parts={parts} group={group} />}

        {departed.length > 0 && (
          <p className="muted">
            {departed.map((member) => member.name).join(", ")} left the group, so this expense can’t change
            until they rejoin.
          </p>
        )}
        <ErrorText error={problem ?? save.error ?? remove.error} />
        <div className="dialog-actions">
          {expense && departed.length === 0 && (
            <ConfirmButton confirm="Delete for everyone?" disabled={busy} onConfirm={() => remove.mutate()}>
              Delete
            </ConfirmButton>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || departed.length > 0}>
            {expense ? "Save changes" : "Add expense"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function preview(mode: SplitMode, total: number | null, parts: SplitPart[]): Map<number, number> | null {
  if (!total || mode === "exact" || parts.length === 0 || parts.some((part) => Number.isNaN(part.value)))
    return null;
  return new Map(computeShares(mode, total, parts).map((share) => [share.userId, share.cents]));
}

function Remaining({ total, parts, group }: { total: number | null; parts: SplitPart[]; group: Group }) {
  const left = (total ?? 0) - parts.reduce((sum, part) => sum + part.value, 0);
  if (!total || Number.isNaN(left)) return null;
  return (
    <p className={left === 0 ? "plus" : "minus"} aria-live="polite">
      {left === 0
        ? "Adds up exactly"
        : `${money(Math.abs(left), group.currency)} ${left > 0 ? "left to assign" : "more than the total"}`}
    </p>
  );
}
