import { type Group, parseAmount, toDecimal } from "@fairshare/shared";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { request } from "../api.ts";
import { Dialog } from "../components/Dialog.tsx";
import { useToast } from "../components/Toast.tsx";
import { ErrorText } from "../components/ui.tsx";
import { today } from "../format.ts";

/** For part payments, or ones that differ from the suggestions. */
export function PaymentDialog({ group, me, onClose }: { group: Group; me: number; onClose: () => void }) {
  const toast = useToast();
  const people = group.members.filter((member) => member.active);
  const [from, setFrom] = useState(me);
  const [to, setTo] = useState(people.find((member) => member.id !== me)?.id ?? me);
  const pay = useMutation({
    mutationFn: async (form: FormData) => {
      const amountCents = parseAmount(String(form.get("amount")), group.currency);
      if (!amountCents) throw new Error(`Enter an amount such as ${toDecimal(1250, group.currency)}`);
      if (from === to) throw new Error("Choose two different people");
      const body = { from, to, amountCents, paidOn: form.get("paidOn"), revision: group.revision };
      return request("POST", `/groups/${group.id}/payments`, body);
    },
    onSuccess: () => {
      toast({ message: "Payment recorded" });
      onClose();
    },
  });
  const options = people.map(({ id, name }) => (
    <option key={id} value={id}>
      {id === me ? "You" : name}
    </option>
  ));
  return (
    <Dialog title="Record a payment" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          pay.mutate(new FormData(event.currentTarget));
        }}
      >
        <div className="pair">
          <label>
            Who paid?
            <select value={from} onChange={(event) => setFrom(Number(event.target.value))}>
              {options}
            </select>
          </label>
          <label>
            Who received it?
            <select value={to} onChange={(event) => setTo(Number(event.target.value))}>
              {options}
            </select>
          </label>
        </div>
        <label>
          Amount in {group.currency}
          <input
            name="amount"
            className="amount-input"
            required
            inputMode="decimal"
            autoComplete="off"
            placeholder={toDecimal(0, group.currency)}
          />
        </label>
        <label>
          Date
          <input name="paidOn" type="date" required defaultValue={today()} />
        </label>
        <ErrorText error={pay.error} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={pay.isPending}>
            Record payment
          </button>
        </div>
      </form>
    </Dialog>
  );
}
