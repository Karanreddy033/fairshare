import { useMutation } from "@tanstack/react-query";
import { request } from "../api.ts";
import { ErrorText } from "./ui.tsx";

export function ConfirmBanner({ email }: { email: string }) {
  const send = useMutation({ mutationFn: () => request("POST", "/email/send-confirmation") });
  return (
    <aside className="banner" aria-label="Confirm your email address">
      {send.isSuccess ? (
        <p role="status">Link sent to {email}. If you can’t see it, check your spam folder.</p>
      ) : (
        <>
          <p className="grow">Confirm {email}, so you can get back in if you forget your password.</p>
          <button type="button" className="small" disabled={send.isPending} onClick={() => send.mutate()}>
            Email me a link
          </button>
          <ErrorText error={send.error} />
        </>
      )}
    </aside>
  );
}
