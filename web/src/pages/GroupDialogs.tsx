import type { Group } from "@fairshare/shared";
import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { useLocation } from "wouter";
import { request } from "../api.ts";
import { Dialog } from "../components/Dialog.tsx";
import { useToast } from "../components/Toast.tsx";
import { ConfirmButton, ErrorText } from "../components/ui.tsx";

export function InviteDialog({ group, onClose }: { group: Group; onClose: () => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const link = `${location.origin}/join/${group.inviteCode}`;
  const replace = useMutation({
    mutationFn: () => request("POST", `/groups/${group.id}/invite`),
    onSuccess: () => toast({ message: "New link ready. The old one no longer works." }),
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast({ message: "Invite link copied" });
      onClose();
    } catch {
      input.current?.select(); // clipboard access refused, so make copying by hand easy
    }
  };
  return (
    <Dialog title={`Invite people to ${group.name}`} onClose={onClose}>
      <div className="stack">
        <label>
          Invite link
          <input ref={input} readOnly value={link} onFocus={(event) => event.target.select()} />
          <small className="muted">Anyone with this link can join the group</small>
        </label>
        <ErrorText error={replace.error} />
        <div className="dialog-actions">
          <ConfirmButton
            confirm="Stop the old link working?"
            disabled={replace.isPending}
            onConfirm={() => replace.mutate()}
          >
            Replace link
          </ConfirmButton>
          <button type="button" className="primary" onClick={copy}>
            Copy link
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function SettingsDialog({ group, me, onClose }: { group: Group; me: number; onClose: () => void }) {
  const toast = useToast();
  const [, navigate] = useLocation();
  const path = `/groups/${group.id}`;
  const rename = useMutation({
    mutationFn: (values: object) => request("PATCH", path, values),
    onSuccess: () => {
      toast({ message: "Group renamed" });
      onClose();
    },
  });
  const leave = useMutation({
    mutationFn: () => request("POST", `${path}/leave`),
    onSuccess: () => {
      toast({ message: `You left ${group.name}` });
      navigate("/");
    },
  });
  const settled = group.members.find((member) => member.id === me)?.balanceCents === 0;
  const isLast = group.members.filter((member) => member.active).length === 1;
  return (
    <Dialog title="Group settings" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          rename.mutate(Object.fromEntries(new FormData(event.currentTarget)));
        }}
      >
        <label>
          Name
          <input name="name" required maxLength={80} defaultValue={group.name} />
        </label>
        <ErrorText error={rename.error} />
        <button type="submit" disabled={rename.isPending}>
          Save name
        </button>
      </form>
      <div className="section">
        <h3>Export</h3>
        <p className="muted">Every expense and payment as a CSV file, for Excel or Google Sheets.</p>
        <a className="button" href={`/api${path}/export.csv`} download>
          Download CSV
        </a>
      </div>
      <div className="section">
        <h3>{isLast ? "Delete group" : "Leave group"}</h3>
        <p className="muted">
          {!settled
            ? "Settle your balance first, then you can leave."
            : isLast
              ? "You are the last person here, so leaving deletes the group and its history."
              : "Past expenses stay for the others. You can rejoin with an invite link."}
        </p>
        <ErrorText error={leave.error} />
        <ConfirmButton
          confirm={isLast ? "Delete everything?" : "Leave now?"}
          disabled={!settled || leave.isPending}
          onConfirm={() => leave.mutate()}
        >
          {isLast ? "Delete group" : "Leave group"}
        </ConfirmButton>
      </div>
    </Dialog>
  );
}
