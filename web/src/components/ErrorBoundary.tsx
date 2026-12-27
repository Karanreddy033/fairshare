import { Component, type ReactNode } from "react";

/** Last resort for a bug while drawing the page: say so, instead of leaving it blank. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="empty">
        <h1>Something went wrong</h1>
        <p>Your data is safe. Reloading the page usually fixes this.</p>
        <button type="button" className="primary" onClick={() => location.assign("/")}>
          Reload FairShare
        </button>
      </main>
    );
  }
}
