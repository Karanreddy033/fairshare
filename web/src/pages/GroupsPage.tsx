import { CURRENCIES, type Currency, type GroupSummary } from "@fairshare/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { groupsQuery, request } from "../api.ts";
import { Dialog } from "../components/Dialog.tsx";
import { ErrorText, LoadError, Loading, useTitle } from "../components/ui.tsx";
import { joinNames, money } from "../format.ts";

export function GroupsPage() {
  const groups = useQuery(groupsQuery);
  const [dialog, setDialog] = useState<"create" | "join" | null>(null);
  useTitle("Your groups");

  if (groups.isPending) return <Loading label="Loading your groups" />;
  if (groups.isError) return <LoadError error={groups.error} retry={groups.refetch} />;

  return (
    <div className="narrow">
      {groups.data.length === 0 ? (
        <div className="empty">
          <h1>Start with a group</h1>
          <p>Make one for a trip, a flat or a night out, then invite the people you share costs with.</p>
          <div className="buttons">
            <button type="button" className="primary" onClick={() => setDialog("create")}>
              <Plus size={18} aria-hidden /> New group
            </button>
            <button type="button" onClick={() => setDialog("join")}>
              Use an invite
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="page-head">
            <h1>Your groups</h1>
            <div className="buttons">
              <button type="button" onClick={() => setDialog("join")}>
                Use an invite
              </button>
              <button type="button" className="primary" onClick={() => setDialog("create")}>
                <Plus size={18} aria-hidden /> New group
              </button>
            </div>
          </div>
          <Totals groups={groups.data} />
          <ul className="rows group-list">
            {groups.data.map((group) => (
              <li key={group.id}>
                <Link href={`/groups/${group.id}`}>
                  <span className="grow">
                    <strong>{group.name}</strong>
                    <small className="muted">{joinNames(group.members)}</small>
                  </span>
                  <Balance cents={group.balanceCents} currency={group.currency} />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {dialog === "create" && (
        <CreateDialog currency={groups.data[0]?.currency ?? "USD"} onClose={() => setDialog(null)} />
      )}
      {dialog === "join" && <JoinDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function Balance({ cents, currency }: { cents: number; currency: Currency }) {
  if (cents === 0) return <span className="muted">Settled</span>;
  return (
    <span className="stake">
      <small className="muted">{cents > 0 ? "you get back" : "you owe"}</small>
      <span className={cents > 0 ? "amount plus" : "amount minus"}>{money(Math.abs(cents), currency)}</span>
    </span>
  );
}

/** Different currencies cannot be added together, so each one gets its own total. */
function Totals({ groups }: { groups: GroupSummary[] }) {
  const totals = new Map<Currency, number>();
  for (const group of groups)
    totals.set(group.currency, (totals.get(group.currency) ?? 0) + group.balanceCents);
  const open = [...totals].filter(([, cents]) => cents !== 0);
  const describe = (sign: 1 | -1) =>
    joinNames(
      open.filter(([, cents]) => cents * sign > 0).map(([currency, cents]) => money(cents * sign, currency)),
    );
  const [owed, owing] = [describe(1), describe(-1)];
  return (
    <p className="totals">
      {open.length === 0 && "You are settled in every group."}
      {owed && (
        <>
          Overall, you get back <b className="amount">{owed}</b>
        </>
      )}
      {owed && owing && " and owe "}
      {!owed && owing && "Overall, you owe "}
      {owing && <b className="amount">{owing}</b>}
      {open.length > 0 && "."}
    </p>
  );
}

function CreateDialog({ currency, onClose }: { currency: Currency; onClose: () => void }) {
  const [, navigate] = useLocation();
  const create = useMutation({
    mutationFn: (values: object) => request<{ id: number }>("POST", "/groups", values),
    onSuccess: ({ id }) => navigate(`/groups/${id}`),
  });
  return (
    <Dialog title="New group" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(Object.fromEntries(new FormData(event.currentTarget)));
        }}
      >
        <label>
          Name
          <input name="name" required maxLength={80} placeholder="Lisbon trip" />
        </label>
        <label>
          Currency
          <select name="currency" defaultValue={currency} aria-describedby="currency-hint">
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code} – {new Intl.DisplayNames(undefined, { type: "currency" }).of(code)}
              </option>
            ))}
          </select>
          <small id="currency-hint" className="muted">
            This cannot be changed later
          </small>
        </label>
        <ErrorText error={create.error} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={create.isPending}>
            Create group
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function JoinDialog({ onClose }: { onClose: () => void }) {
  const [, navigate] = useLocation();
  return (
    <Dialog title="Use an invite" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const invite = String(new FormData(event.currentTarget).get("invite")).trim();
          navigate(`/join/${encodeURIComponent(invite.split("/").pop() ?? "")}`);
        }}
      >
        <label>
          Invite link or code
          <input name="invite" required pattern=".*[^\s\/]\s*" title="Paste the link or code you were sent" />
        </label>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Continue
          </button>
        </div>
      </form>
    </Dialog>
  );
}
