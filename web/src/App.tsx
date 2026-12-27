import type { User } from "@fairshare/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Route, Switch } from "wouter";
import { sessionQuery, useLiveUpdates } from "./api.ts";
import { Avatar, LoadError, Loading } from "./components/ui.tsx";
import { AccountDialog } from "./pages/AccountDialog.tsx";
import { GroupPage } from "./pages/GroupPage.tsx";
import { GroupsPage } from "./pages/GroupsPage.tsx";
import { JoinPage } from "./pages/JoinPage.tsx";
import { SignInPage } from "./pages/SignInPage.tsx";

export function App() {
  const session = useQuery(sessionQuery);
  if (session.isPending) return <Loading label="Loading FairShare" />;
  if (session.isError) return <LoadError error={session.error} retry={session.refetch} />;
  // Signing in keeps the address, so an invite link still works afterwards.
  return session.data ? <SignedIn user={session.data} /> : <SignInPage />;
}

function SignedIn({ user }: { user: User }) {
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
