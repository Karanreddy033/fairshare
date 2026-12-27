import type { User } from "@fairshare/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useRoute } from "wouter";
import { request, switchUser } from "../api.ts";
import { SignedOutLayout } from "../components/SignedOutLayout.tsx";
import { ErrorText, useTitle } from "../components/ui.tsx";

export function SignInPage({ emailEnabled }: { emailEnabled: boolean }) {
  const [invited] = useRoute("/join/:code");
  const [isNew, setIsNew] = useState(invited);
  const client = useQueryClient();
  const signIn = useMutation({
    mutationFn: (values: object) => request<User>("POST", isNew ? "/register" : "/login", values),
    onSuccess: (user) => switchUser(client, user),
  });
  useTitle(isNew ? "Create account" : "Sign in");

  return (
    <SignedOutLayout>
      <form
        className="signin-form"
        onSubmit={(event) => {
          event.preventDefault();
          signIn.mutate(Object.fromEntries(new FormData(event.currentTarget)));
        }}
      >
        <h2>{isNew ? "Create your account" : "Welcome back"}</h2>
        {invited && (
          <p className="muted">You have been invited to a group. Sign in or create an account to see it.</p>
        )}
        {isNew && (
          <label>
            Name
            <input name="name" required maxLength={80} autoComplete="name" />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" required maxLength={254} autoComplete="email" />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            required
            minLength={isNew ? 8 : undefined}
            maxLength={200}
            autoComplete={isNew ? "new-password" : "current-password"}
            aria-describedby={isNew ? "password-hint" : undefined}
          />
          {isNew && (
            <small id="password-hint" className="muted">
              At least 8 characters
            </small>
          )}
        </label>
        <ErrorText error={signIn.error} />
        <button type="submit" className="primary" disabled={signIn.isPending}>
          {isNew ? "Create account" : "Sign in"}
        </button>
        {!isNew && emailEnabled && <Link href="/forgot-password">Forgot your password?</Link>}
        <p className="muted">
          {isNew ? "Already have an account?" : "New to FairShare?"}{" "}
          <button
            type="button"
            className="link"
            onClick={() => {
              setIsNew(!isNew);
              signIn.reset();
            }}
          >
            {isNew ? "Sign in" : "Create an account"}
          </button>
        </p>
      </form>
    </SignedOutLayout>
  );
}
