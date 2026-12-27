import type { ReactNode } from "react";
import { Link } from "wouter";

export function SignedOutLayout({ children }: { children: ReactNode }) {
  return (
    <main className="signin">
      <section className="pitch">
        <Link href="/" className="brand">
          <img src="/icon.svg" alt="" width="26" height="26" />
          FairShare
        </Link>
        <h1>Split the costs, keep the friends.</h1>
        <p>Add what everyone paid. FairShare works out the fewest payments that settle the whole group.</p>
      </section>
      {children}
    </main>
  );
}
