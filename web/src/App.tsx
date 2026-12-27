import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type GroupSummary, type User } from "./api";
import { GroupView } from "./GroupView";

/** Runs an action while tracking its error message and busy state. */
export function useAction() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await action(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return { error, busy, run };
}

export function App() {
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState("");
  useEffect(() => {
    api<User>("GET", "/me").then(setUser, (e) => {
      if (e instanceof ApiError && e.status === 401) setUser(null);
      else setError((e as Error).message);
    });
  }, []);
  if (error) return <p className="error page" role="alert">{error}</p>;
  if (user === undefined) return <p className="page muted">Loading…</p>;
  return user ? <Home user={user} onLogout={() => setUser(null)} /> : <SignIn onDone={setUser} />;
}

function SignIn({ onDone }: { onDone: (user: User) => void }) {
  const [isNew, setIsNew] = useState(false);
  const { error, busy, run } = useAction();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => onDone(await api<User>("POST", isNew ? "/register" : "/login", values)));
  };
  return (
    <main className="signin">
      <h1>FairShare</h1>
      <p className="muted">Split group costs, then settle up in the fewest payments.</p>
      <form className="card stack" onSubmit={submit}>
        <h2>{isNew ? "Create your account" : "Sign in"}</h2>
        {isNew && <label>Name<input name="name" required maxLength={80} autoComplete="name" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password
          <input name="password" type="password" required minLength={8} autoComplete={isNew ? "new-password" : "current-password"} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button disabled={busy}>{isNew ? "Create account" : "Sign in"}</button>
        <button type="button" className="link" onClick={() => setIsNew(!isNew)}>
          {isNew ? "I already have an account" : "Create a new account"}
        </button>
      </form>
    </main>
  );
}

function Home({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [groups, setGroups] = useState<GroupSummary[]>();
  const [selected, setSelected] = useState<number>();
  const { error, busy, run } = useAction();
  const load = useCallback(async (select?: number) => {
    const list = await api<GroupSummary[]>("GET", "/groups");
    setGroups(list);
    setSelected((current) => select ?? current ?? list[0]?.id);
  }, []);
  useEffect(() => { void run(() => load()); }, [load]);

  const submit = (path: string) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void run(async () => {
      const group = await api<GroupSummary>("POST", path, Object.fromEntries(new FormData(form)));
      form.reset();
      await load(group.id);
    });
  };

  return (
    <>
      <header>
        <strong className="brand">FairShare</strong>
        <span className="muted">{user.name}</span>
        <button className="quiet" onClick={() => void run(async () => { await api("POST", "/logout"); onLogout(); })}>Sign out</button>
      </header>
      <div className="layout">
        <aside className="stack">
          <h2>Groups</h2>
          <nav aria-label="Groups">
            {groups?.map((g) => (
              <button key={g.id} className="group" aria-current={g.id === selected} onClick={() => setSelected(g.id)}>{g.name}</button>
            ))}
          </nav>
          <form className="inline" onSubmit={submit("/groups")}>
            <input name="name" aria-label="New group name" placeholder="New group name" required maxLength={80} />
            <button disabled={busy}>Create</button>
          </form>
          <form className="inline" onSubmit={submit("/groups/join")}>
            <input name="inviteCode" aria-label="Invite code" placeholder="Invite code" required maxLength={40} />
            <button disabled={busy} className="quiet">Join</button>
          </form>
          {error && <p className="error" role="alert">{error}</p>}
        </aside>
        <main>
          {selected !== undefined
            ? <GroupView key={selected} groupId={selected} user={user} />
            : groups && <p className="card muted">Create a group, or join one with an invite code from a friend.</p>}
        </main>
      </div>
    </>
  );
}
