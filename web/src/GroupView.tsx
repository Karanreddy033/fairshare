import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, money, parseCents, type Group, type User } from "./api";
import { useAction } from "./App";

const balanceVerb = (isOwed: boolean, isYou: boolean) =>
  isOwed ? (isYou ? "get back" : "gets back") : (isYou ? "owe" : "owes");

export function GroupView({ groupId, user }: { groupId: number; user: User }) {
  const [group, setGroup] = useState<Group>();
  const { error, busy, run } = useAction();
  const path = `/groups/${groupId}`;
  const load = useCallback(async () => setGroup(await api<Group>("GET", path)), [path]);
  useEffect(() => { void run(load); }, [load]);

  if (!group) return error ? <p className="error" role="alert">{error}</p> : <p className="muted">Loading…</p>;

  const names = new Map(group.members.map((m) => [m.id, m.id === user.id ? "You" : m.name]));
  const name = (id: number) => names.get(id) ?? "Unknown";
  const change = (method: string, suffix: string, body?: unknown) =>
    run(async () => { await api(method, path + suffix, body); await load(); });
  const activity = [
    ...group.expenses.map((e) => ({ kind: "expense" as const, ...e })),
    ...group.payments.map((p) => ({ kind: "payment" as const, ...p })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="stack">
      <div className="title">
        <h1>{group.name}</h1>
        <span className="muted">Invite code <code>{group.inviteCode}</code></span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="columns">
        <section className="card">
          <h2>Balances</h2>
          <ul>
            {group.members.map((m) => (
              <li key={m.id}>
                <span>{name(m.id)}</span>
                <span className={m.balanceCents > 0 ? "amount plus" : m.balanceCents < 0 ? "amount minus" : "amount muted"}>
                  {m.balanceCents === 0 ? "settled" : `${balanceVerb(m.balanceCents > 0, m.id === user.id)} ${money(Math.abs(m.balanceCents))}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <h2>Settle up</h2>
          {group.settlement.length === 0 ? <p className="muted">Everyone is settled.</p> : (
            <ul>
              {group.settlement.map((t) => (
                <li key={`${t.from}-${t.to}`}>
                  <span>{name(t.from)} → {name(t.to)} <b className="amount">{money(t.cents)}</b></span>
                  <button className="quiet" disabled={busy}
                    aria-label={`Mark ${money(t.cents)} from ${name(t.from)} to ${name(t.to)} as paid`}
                    onClick={() => void change("POST", "/payments", { from: t.from, to: t.to, amountCents: t.cents })}>
                    Mark paid
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ExpenseForm group={group} user={user} name={name} onAdded={load} />

      <section className="card">
        <h2>Activity</h2>
        {activity.length === 0 && <p className="muted">No expenses yet. Add the first one above.</p>}
        <ul>
          {activity.map((item) => (
            <li key={`${item.kind}-${item.id}`}>
              {item.kind === "expense" ? (
                <>
                  <span>
                    <b>{item.description}</b><br />
                    <small className="muted">{name(item.paidBy)} paid, split between {item.participants.map(name).join(", ")}</small>
                  </span>
                  <span className="actions">
                    <span className="amount">{money(item.amountCents)}</span>
                    <button className="quiet" disabled={busy} aria-label={`Delete ${item.description}`}
                      onClick={() => { if (confirm(`Delete "${item.description}"?`)) void change("DELETE", `/expenses/${item.id}`); }}>
                      Delete
                    </button>
                  </span>
                </>
              ) : (
                <>
                  <span>{name(item.from)} paid {name(item.to)}</span>
                  <span className="amount">{money(item.amountCents)}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ExpenseForm({ group, user, name, onAdded }: {
  group: Group; user: User; name: (id: number) => string; onAdded: () => Promise<void>;
}) {
  const { error, busy, run } = useAction();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      const amountCents = parseCents(String(data.get("amount")));
      if (amountCents === null) throw new Error("Enter an amount such as 12.50");
      const participants = data.getAll("participants").map(Number);
      if (participants.length === 0) throw new Error("Choose at least one person to split with");
      await api("POST", `/groups/${group.id}/expenses`, {
        description: data.get("description"), amountCents, paidBy: Number(data.get("paidBy")), participants,
      });
      form.reset();
      await onAdded();
    });
  };
  return (
    <form className="card stack" onSubmit={submit}>
      <h2>Add an expense</h2>
      <div className="fields">
        <label>Description<input name="description" required maxLength={120} placeholder="Dinner" /></label>
        <label>Amount (USD)<input name="amount" required inputMode="decimal" placeholder="0.00" /></label>
        <label>Paid by
          <select name="paidBy" defaultValue={user.id}>
            {group.members.map((m) => <option key={m.id} value={m.id}>{name(m.id)}</option>)}
          </select>
        </label>
      </div>
      <fieldset>
        <legend>Split evenly between</legend>
        {group.members.map((m) => (
          <label key={m.id} className="check">
            <input type="checkbox" name="participants" value={m.id} defaultChecked /> {name(m.id)}
          </label>
        ))}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button disabled={busy}>Add expense</button>
    </form>
  );
}
