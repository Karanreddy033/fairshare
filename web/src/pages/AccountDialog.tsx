import type { User } from "@fairshare/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { endSession, request, sessionQuery } from "../api.ts";
import { Dialog } from "../components/Dialog.tsx";
import { useToast } from "../components/Toast.tsx";
import { ErrorText } from "../components/ui.tsx";

export function AccountDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const rename = useMutation({
    mutationFn: (values: object) => request<User>("PATCH", "/account", values),
    onSuccess: (updated) => {
      client.setQueryData(sessionQuery.queryKey, updated);
      toast({ message: "Name updated" });
      onClose();
    },
  });
  const changePassword = useMutation({
    mutationFn: (values: object) => request("POST", "/account/password", values),
    onSuccess: () => {
      toast({ message: "Password changed. Your other devices are signed out." });
      onClose();
    },
  });
  const signOut = useMutation({
    mutationFn: () => request("POST", "/logout"),
    onSuccess: () => {
      navigate("/");
      endSession(client);
    },
  });

  return (
    <Dialog title="Your account" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          rename.mutate(Object.fromEntries(new FormData(event.currentTarget)));
        }}
      >
        <label>
          Name
          <input name="name" required maxLength={80} defaultValue={user.name} autoComplete="name" />
        </label>
        <ErrorText error={rename.error} />
        <button type="submit" disabled={rename.isPending}>
          Save name
        </button>
      </form>
      <form
        className="section"
        onSubmit={(event) => {
          event.preventDefault();
          changePassword.mutate(Object.fromEntries(new FormData(event.currentTarget)));
        }}
      >
        <h3>Change password</h3>
        <input type="hidden" name="username" autoComplete="username" value={user.email} />
        <label>
          Current password
          <input name="current" type="password" required maxLength={200} autoComplete="current-password" />
        </label>
        <label>
          New password
          <input
            name="next"
            type="password"
            required
            minLength={8}
            maxLength={200}
            autoComplete="new-password"
          />
        </label>
        <ErrorText error={changePassword.error} />
        <button type="submit" disabled={changePassword.isPending}>
          Change password
        </button>
      </form>
      <div className="section">
        <p className="muted">Signed in as {user.email}</p>
        <ErrorText error={signOut.error} />
        <button type="button" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          Sign out
        </button>
      </div>
    </Dialog>
  );
}
