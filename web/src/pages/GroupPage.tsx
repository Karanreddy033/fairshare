import type { Expense, Group, Transfer } from "@fairshare/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Link2, Plus, Settings } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";
import { ApiError, groupQuery, request } from "../api.ts";
import { useToast } from "../components/Toast.tsx";
import { Avatar, ErrorText, LoadError, Loading, useTitle } from "../components/ui.tsx";
import { money, type NameOf, payPhrase, today } from "../format.ts";
import { Activity } from "./Activity.tsx";
import { ExpenseDialog } from "./ExpenseDialog.tsx";
import { InviteDialog, SettingsDialog } from "./GroupDialogs.tsx";
import { PaymentDialog } from "./PaymentDialog.tsx";

type Open = { kind: "add" | "invite" | "settings" | "payment" } | { kind: "edit"; expense: Expense } | null;

export function GroupPage({ groupId, me }: { groupId: number; me: number }) {
  const query = useQuery(groupQuery(groupId));
  const [open, setOpen] = useState<Open>(null);
  useTitle(query.data?.name);

  if (query.isPending) return <Loading label="Loading group" />;
  if (query.isError && (!query.data || (query.error as ApiError).status === 404)) {
    if (!(query.error instanceof ApiError && query.error.status < 500)) {
      return <LoadError error={query.error} retry={query.refetch} />;
    }
    return (
      <div className="empty">
        <h1>Group not found</h1>
        <p>It may have been deleted, or you may need a new invite.</p>
        <Link href="/">Go to your groups</Link>
      </div>
    );
  }

  const group = query.data;
  const names = new Map(group.members.map((member) => [member.id, member.name]));
  const nameOf: NameOf = (id) => names.get(id) ?? "Someone";
  const active = group.members.filter((member) => member.active);
  const close = () => setOpen(null);

  return (
    <>
      <Link href="/" className="back">
        <ArrowLeft size={18} aria-hidden /> Your groups
      </Link>
      <div className="page-head">
        <div>
          <h1>{group.name}</h1>
          <p className="people">
            <span className="avatars">
              {active.slice(0, 5).map((member) => (
                <Avatar key={member.id} id={member.id} name={member.name} />
              ))}
            </span>
            <span className="muted">
              {active.length === 1 ? "Just you so far" : `${active.length} people`}
            </span>
          </p>
        </div>
        <div className="buttons">
          <button
            type="button"
            className="icon"
            aria-label="Group settings"
            onClick={() => setOpen({ kind: "settings" })}
          >
            <Settings size={20} aria-hidden />
          </button>
          <button type="button" onClick={() => setOpen({ kind: "invite" })}>
            <Link2 size={18} aria-hidden /> Invite
          </button>
          <button type="button" className="primary add" onClick={() => setOpen({ kind: "add" })}>
            <Plus size={18} aria-hidden /> Add expense
          </button>
        </div>
      </div>

      <div className="group-layout">
        <div className="rail">
          <Standing group={group} me={me} />
          <SettleUp group={group} me={me} nameOf={nameOf} onOther={() => setOpen({ kind: "payment" })} />
          {group.members.length > 1 && <Balances group={group} me={me} />}
        </div>
        <Activity
          group={group}
          me={me}
          nameOf={nameOf}
          onEdit={(expense) => setOpen({ kind: "edit", expense })}
        />
      </div>

      {open?.kind === "add" && <ExpenseDialog group={group} me={me} nameOf={nameOf} onClose={close} />}
      {open?.kind === "edit" && (
        <ExpenseDialog group={group} me={me} nameOf={nameOf} expense={open.expense} onClose={close} />
      )}
      {open?.kind === "payment" && <PaymentDialog group={group} me={me} onClose={close} />}
      {open?.kind === "invite" && <InviteDialog group={group} onClose={close} />}
      {open?.kind === "settings" && <SettingsDialog group={group} me={me} onClose={close} />}
    </>
  );
}

function Standing({ group, me }: { group: Group; me: number }) {
  const cents = group.members.find((member) => member.id === me)?.balanceCents ?? 0;
  return (
    <section className="standing" aria-label="Your balance">
      {cents === 0 ? (
        <p className="standing-amount">You’re settled up</p>
      ) : (
        <>
          <p>{cents > 0 ? "You get back" : "You owe"}</p>
          <p className="standing-amount amount">{money(Math.abs(cents), group.currency)}</p>
        </>
      )}
    </section>
  );
}

function SettleUp(props: { group: Group; me: number; nameOf: NameOf; onOther: () => void }) {
  const { group, me, nameOf } = props;
  const toast = useToast();
  const undo = useMutation({
    mutationFn: (id: number) => request("DELETE", `/groups/${group.id}/payments/${id}`),
    onSuccess: () => toast({ message: "Payment removed" }),
    onError: (error) => toast({ message: error.message }),
  });
  const pay = useMutation({
    mutationFn: ({ from, to, cents }: Transfer) =>
      request<{ id: number }>("POST", `/groups/${group.id}/payments`, {
        from,
        to,
        amountCents: cents,
        paidOn: today(),
        revision: group.revision,
      }),
    onSuccess: ({ id }, { cents }) =>
      toast({
        message: `Recorded a payment of ${money(cents, group.currency)}`,
        action: { label: "Undo", run: () => undo.mutate(id) },
      }),
  });
  if (group.members.length === 1) return null;

  // Your own payments first: they are the ones you can act on.
  const mine = (transfer: Transfer) => Number(transfer.from === me || transfer.to === me);
  const transfers = group.settlement.toSorted((a, b) => mine(b) - mine(a));
  return (
    <section>
      <h2>Settle up</h2>
      {transfers.length === 0 ? (
        <p className="muted">Nobody owes anything.</p>
      ) : (
        <ul className="rows">
          {transfers.map((transfer) => {
            const phrase = payPhrase(transfer, me, nameOf);
            const amount = money(transfer.cents, group.currency);
            return (
              <li key={`${transfer.from}-${transfer.to}`}>
                <span className="grow">
                  {phrase} <b className="amount">{amount}</b>
                </span>
                <button
                  type="button"
                  className="small"
                  disabled={pay.isPending || undo.isPending}
                  aria-label={`Mark paid: ${phrase} ${amount}`}
                  onClick={() => pay.mutate(transfer)}
                >
                  Mark paid
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ErrorText error={pay.error} />
      <button type="button" className="link" onClick={props.onOther}>
        Record a different payment
      </button>
    </section>
  );
}

/** Bars grow right from the middle for people owed money, and left for people who owe. */
function Balances({ group, me }: { group: Group; me: number }) {
  const shown = group.members.filter((member) => member.active || member.balanceCents !== 0);
  const largest = Math.max(1, ...shown.map((member) => Math.abs(member.balanceCents)));
  return (
    <section>
      <h2>Balances</h2>
      <ul className="balances">
        {shown.map(({ id, name, balanceCents }) => (
          <li key={id}>
            <span className="name">{id === me ? `${name} (you)` : name}</span>
            <span className={`amount ${balanceCents > 0 ? "plus" : balanceCents < 0 ? "minus" : "muted"}`}>
              {balanceCents === 0
                ? "settled"
                : `${balanceCents > 0 ? "gets" : "owes"} ${money(Math.abs(balanceCents), group.currency)}`}
            </span>
            <span
              className={balanceCents < 0 ? "bar minus" : "bar plus"}
              style={{ "--size": Math.abs(balanceCents) / largest }}
              aria-hidden
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
