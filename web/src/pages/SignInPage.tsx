import type { User } from "@fairshare/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useRoute } from "wouter";
import { request, sessionQuery } from "../api.ts";
import { ErrorText, useTitle } from "../components/ui.tsx";

export function SignInPage() {
  const [invited] = useRoute("/join/:code");
  const [isNew, setIsNew] = useState(invited);
  const client = useQueryClient();
  const signIn = useMutation({
    mutationFn: (values: object) => request<User>("POST", isNew ? "/register" : "/login", values),
    onSuccess: (user) => client.setQueryData(sessionQuery.queryKey, user),
  });
  useTitle(isNew ? "Create account" : "Sign in");

  return (
    <main className="signin">
      <section className="pitch">
        <p className="brand">
          <img src="/icon.svg" alt="" width="26" height="26" />
          FairShare
        </p>
        <h1>Split the costs, keep the friends.</h1>
        <p>Add what everyone paid. FairShare works out the fewest payments that settle the whole group.</p>
      </section>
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
    </main>
  );
}
