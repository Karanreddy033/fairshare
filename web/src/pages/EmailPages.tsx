import type { User } from "@fairshare/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { request, sessionQuery, switchUser } from "../api.ts";
import { SignedOutLayout } from "../components/SignedOutLayout.tsx";
import { useToast } from "../components/Toast.tsx";
import { ErrorText, useTitle } from "../components/ui.tsx";

/** Take the token out of the address, so it is not left in the browser history or shared by accident. */
function useLinkToken(): string {
  const [token] = useState(() => location.hash.slice(1));
  useEffect(() => {
    if (location.hash) history.replaceState(history.state, "", location.pathname);
  }, []);
  return token;
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  useTitle(title);
  return (
    <SignedOutLayout>
      <div className="signin-form stack">
        <h2>{title}</h2>
        {children}
      </div>
    </SignedOutLayout>
  );
}

export function ForgotPasswordPage({ signedIn }: { signedIn: boolean }) {
  const forgot = useMutation({
    mutationFn: (email: string) => request("POST", "/password/forgot", { email }),
  });
  const back = <Link href="/">{signedIn ? "Go to your groups" : "Back to sign in"}</Link>;
  if (forgot.isSuccess) {
    return (
      <Panel title="Check your email">
        <p role="status">
          If {forgot.variables} has a FairShare account, a link to choose a new password is on its way. It
          works for one hour.
        </p>
        <p className="muted">
          Nothing after a few minutes? Check your spam folder, and that the address is right.
        </p>
        {back}
      </Panel>
    );
  }
  return (
    <Panel title="Reset your password">
      <p className="muted">Enter your email address, and we will send you a link to choose a new password.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          forgot.mutate(String(new FormData(event.currentTarget).get("email")).trim());
        }}
      >
        <label>
          Email
          <input name="email" type="email" required maxLength={254} autoComplete="email" />
        </label>
        <ErrorText error={forgot.error} />
        <button type="submit" className="primary" disabled={forgot.isPending}>
          Send link
        </button>
      </form>
      {back}
    </Panel>
  );
}

export function ResetPasswordPage({ emailEnabled }: { emailEnabled: boolean }) {
  const token = useLinkToken();
  const client = useQueryClient();
  const toast = useToast();
  const [, navigate] = useLocation();
  const reset = useMutation({
    mutationFn: (password: string) => request<User>("POST", "/password/reset", { token, password }),
    onSuccess: (user) => {
      switchUser(client, user);
      navigate("/", { replace: true });
      toast({ message: "Password changed. Your other devices are signed out." });
    },
  });
  if (!token) return <BrokenLink />;
  return (
    <Panel title="Choose a new password">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          reset.mutate(String(new FormData(event.currentTarget).get("password")));
        }}
      >
        <label>
          New password
          <input
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={200}
            autoComplete="new-password"
            aria-describedby="password-hint"
          />
          <small id="password-hint" className="muted">
            At least 8 characters
          </small>
        </label>
        <ErrorText error={reset.error} />
        <button type="submit" className="primary" disabled={reset.isPending}>
          Change password
        </button>
      </form>
      {reset.isError &&
        (emailEnabled ? (
          <Link href="/forgot-password">Ask for a new link</Link>
        ) : (
          <Link href="/">Go to FairShare</Link>
        ))}
    </Panel>
  );
}

/** Waits for a press, because some email programs open every link to scan it. */
export function ConfirmEmailPage({ signedIn }: { signedIn: boolean }) {
  const token = useLinkToken();
  const client = useQueryClient();
  const confirm = useMutation({
    mutationFn: () => request("POST", "/email/confirm", { token }),
    onSuccess: () => client.invalidateQueries({ queryKey: sessionQuery.queryKey }),
  });
  const next = <Link href="/">{signedIn ? "Go to your groups" : "Go to sign in"}</Link>;
  if (!token) return <BrokenLink />;
  if (confirm.isSuccess) {
    return (
      <Panel title="Email address confirmed">
        <p role="status">Thank you. You can now reset your password by email if you ever forget it.</p>
        {next}
      </Panel>
    );
  }
  return (
    <Panel title="Confirm your email address">
      <p className="muted">One press and you are done.</p>
      <ErrorText error={confirm.error} />
      {confirm.isError ? (
        next
      ) : (
        <button
          type="button"
          className="primary"
          disabled={confirm.isPending}
          onClick={() => confirm.mutate()}
        >
          Confirm email address
        </button>
      )}
    </Panel>
  );
}

function BrokenLink() {
  return (
    <Panel title="This link is incomplete">
      <p className="muted">Open it from the email again, or copy the whole address.</p>
      <Link href="/">Go to FairShare</Link>
    </Panel>
  );
}
