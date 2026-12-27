import type { ActivityItem, Expense, Group, Payment } from "@fairshare/shared";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { ArrowRight, Trash2 } from "lucide-react";
import { activityQuery, request } from "../api.ts";
import { useToast } from "../components/Toast.tsx";
import { ConfirmButton, LoadError, Loading } from "../components/ui.tsx";
import { money, type NameOf, paidPhrase, parseDay } from "../format.ts";

interface Props {
  group: Group;
  me: number;
  nameOf: NameOf;
  onEdit: (expense: Expense) => void;
}

const monthFormat = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const shortMonth = new Intl.DateTimeFormat(undefined, { month: "short" });
const dayOf = (item: ActivityItem) => (item.kind === "expense" ? item.spentOn : item.paidOn);

export function Activity(props: Props) {
  const query = useInfiniteQuery(activityQuery(props.group.id));
  if (query.isPending) return <Loading label="Loading activity" />;
  if (query.isError && !query.data) return <LoadError error={query.error} retry={query.refetch} />;

  const items = query.data.pages.flatMap((page) => page.items);
  const months = Map.groupBy(items, (item) => dayOf(item).slice(0, 7));
  return (
    <section className="activity">
      <h2>Activity</h2>
      {items.length === 0 && (
        <div className="empty">
          <h3>No expenses yet</h3>
          <p>
            {props.group.members.length === 1
              ? "Invite the others, then add the first thing someone paid for."
              : "Add the first thing someone paid for."}
          </p>
        </div>
      )}
      {[...months].map(([month, entries]) => (
        <section key={month}>
          <h3 className="month">{monthFormat.format(parseDay(`${month}-01`))}</h3>
          <ul className="rows">
            {entries.map((item) => (
              <li key={`${item.kind}-${item.id}`}>
                {item.kind === "expense" ? (
                  <ExpenseRow {...props} expense={item} />
                ) : (
                  <PaymentRow {...props} payment={item} />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {query.hasNextPage && (
        <button type="button" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
          Show older activity
        </button>
      )}
    </section>
  );
}

function DayMark({ day }: { day: string }) {
  const date = parseDay(day);
  return (
    <time className="day" dateTime={day}>
      <b>{date.getDate()}</b>
      <small>{shortMonth.format(date)}</small>
    </time>
  );
}

function ExpenseRow({ expense, group, me, nameOf, onEdit }: Props & { expense: Expense }) {
  const share = expense.shares.find((part) => part.userId === me)?.cents;
  const net = (expense.paidBy === me ? expense.amountCents : 0) - (share ?? 0);
  const involved = share !== undefined || expense.paidBy === me;
  return (
    <button type="button" className="entry" onClick={() => onEdit(expense)}>
      <DayMark day={expense.spentOn} />
      <span className="grow">
        <strong>{expense.description}</strong>
        <small className="muted">
          {expense.paidBy === me ? "You" : nameOf(expense.paidBy)} paid{" "}
          {money(expense.amountCents, group.currency)}
        </small>
      </span>
      {net === 0 ? (
        <small className="muted">{involved ? "just for you" : "not involved"}</small>
      ) : (
        <span className="stake">
          <small className="muted">{net > 0 ? "you lent" : "you borrowed"}</small>
          <span className={net > 0 ? "amount plus" : "amount minus"}>
            {money(Math.abs(net), group.currency)}
          </span>
        </span>
      )}
    </button>
  );
}

function PaymentRow({ payment, group, me, nameOf }: Props & { payment: Payment }) {
  const toast = useToast();
  const phrase = paidPhrase(payment, me, nameOf);
  const amount = money(payment.amountCents, group.currency);
  const remove = useMutation({
    mutationFn: () => request("DELETE", `/groups/${group.id}/payments/${payment.id}`),
    onSuccess: () => toast({ message: `Removed: ${phrase} ${amount}` }),
    onError: (error) => toast({ message: error.message }),
  });
  return (
    <div className="entry payment">
      <DayMark day={payment.paidOn} />
      <span className="grow">
        <ArrowRight size={16} aria-hidden /> {phrase} <span className="amount">{amount}</span>
      </span>
      <ConfirmButton
        label={`Remove payment: ${phrase} ${amount}`}
        confirm="Remove payment?"
        disabled={remove.isPending}
        onConfirm={() => remove.mutate()}
      >
        <Trash2 size={18} aria-hidden />
      </ConfirmButton>
    </div>
  );
}
