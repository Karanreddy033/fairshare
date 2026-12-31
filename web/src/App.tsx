import type { User } from "@fairshare/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Redirect, Route, Switch } from "wouter";
import { sessionQuery, useLiveUpdates } from "./api.ts";
import { ConfirmBanner } from "./components/ConfirmBanner.tsx";
import { Avatar, LoadError, Loading } from "./components/ui.tsx";
import { AccountDialog } from "./pages/AccountDialog.tsx";
import { ConfirmEmailPage, ForgotPasswordPage, ResetPasswordPage } from "./pages/EmailPages.tsx";
import { GroupPage } from "./pages/GroupPage.tsx";
import { GroupsPage } from "./pages/GroupsPage.tsx";
import { JoinPage } from "./pages/JoinPage.tsx";
import { SignInPage } from "./pages/SignInPage.tsx";

export function App() {
  // Coming back to the tab checks again: the account may have changed elsewhere, such as by confirming an email.
  const session = useQuery({ ...sessionQuery, refetchOnWindowFocus: "always" });
  if (session.isPending) return <Loading label="Loading FairShare" />;
  if (!session.data) return <LoadError error={session.error} retry={session.refetch} />;
  const { user, emailEnabled } = session.data;
  return (
    <Switch>
      {/* Links in emails work whether or not someone is signed in here. */}
      <Route path="/reset-password">
        <ResetPasswordPage emailEnabled={emailEnabled} />
      </Route>
      <Route path="/confirm-email">
        <ConfirmEmailPage signedIn={user !== null} />
      </Route>
      <Route path="/forgot-password">
        {emailEnabled ? <ForgotPasswordPage signedIn={user !== null} /> : <Redirect to="/" replace />}
      </Route>
      {/* Signing in keeps the address, so an invite link still works afterwards. */}
      <Route>
        {user ? (
          <SignedIn key={user.id} user={user} emailEnabled={emailEnabled} />
        ) : (
          <SignInPage emailEnabled={emailEnabled} />
        )}
      </Route>
    </Switch>
  );
}

function SignedIn({ user, emailEnabled }: { user: User; emailEnabled: boolean }) {
  const [showAccount, setShowAccount] = useState(false);
  useLiveUpdates();
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">
          <img src="/icon.svg" alt="" width="26" height="26" />
          FairShare
        </Link>
        <button type="button" className="account" onClick={() => setShowAccount(true)}>
          <span className="visually-hidden">Account: </span>
          {user.name}
          <Avatar id={user.id} name={user.name} />
        </button>
      </header>
      {emailEnabled && !user.emailVerified && <ConfirmBanner email={user.email} />}
      <main className="page">
        <Switch>
          <Route path="/">
            <GroupsPage />
          </Route>
          <Route path="/groups/:id">
            {({ id }) => <GroupPage key={id} groupId={Number(id)} me={user.id} />}
          </Route>
          <Route path="/join/:code">{({ code }) => <JoinPage code={code} />}</Route>
          <Route>
            <div className="empty">
              <h1>Page not found</h1>
              <Link href="/">Go to your groups</Link>
            </div>
          </Route>
        </Switch>
      </main>
      {showAccount && <AccountDialog user={user} onClose={() => setShowAccount(false)} />}
    </>
  );
}
