import { type ReactNode, useEffect, useState } from "react";

export function Avatar({ id, name }: { id: number; name: string }) {
  const initials = name
    .split(/\s+/)
    .map((word) => [...word][0] ?? "")
    .slice(0, 2)
    .join("");
  // Multiplying by the golden angle keeps neighbouring ids far apart in colour.
  return (
    <span className="avatar" style={{ "--hue": (id * 137.5) % 360 }} aria-hidden>
      {initials.toUpperCase()}
    </span>
  );
}

export function ErrorText({ error }: { error: Error | null | undefined }) {
  return error ? (
    <p className="error" role="alert">
      {error.message}
    </p>
  ) : null;
}

export function LoadError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="empty">
      <ErrorText error={error} />
      <button type="button" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="loading" role="status" aria-label={label}>
      <span />
      <span />
      <span />
    </div>
  );
}

/** Asks for a second press instead of opening another dialog. */
export function ConfirmButton(props: {
  confirm: string;
  /** Describes the first press when the button only shows an icon. */
  label?: string;
  disabled?: boolean;
  onConfirm: () => void;
  children: ReactNode;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 5_000);
    return () => clearTimeout(timer);
  }, [armed]);
  const look = armed ? "danger armed" : props.label ? "icon" : "danger";
  return (
    <button
      type="button"
      className={look}
      disabled={props.disabled}
      aria-label={armed ? undefined : props.label}
      onClick={() => {
        if (armed) props.onConfirm();
        setArmed(!armed);
      }}
    >
      {armed ? props.confirm : props.children}
    </button>
  );
}

export function useTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · FairShare` : "FairShare";
  }, [title]);
}
