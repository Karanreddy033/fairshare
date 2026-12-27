import type { Invite } from "@fairshare/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, Redirect, useLocation } from "wouter";
import { request } from "../api.ts";
import { ErrorText, Loading, useTitle } from "../components/ui.tsx";
import { joinNames } from "../format.ts";

export function JoinPage({ code }: { code: string }) {
  const path = `/invites/${encodeURIComponent(code)}`;
  const [, navigate] = useLocation();
  const invite = useQuery({
    queryKey: ["invite", code],
    queryFn: () => request<Invite>("GET", path),
    gcTime: 0,
  });
  const join = useMutation({
    mutationFn: () => request<{ id: number }>("POST", path),
    onSuccess: ({ id }) => navigate(`/groups/${id}`, { replace: true }),
  });
  useTitle("Join a group");

  if (invite.isPending) return <Loading label="Loading invite" />;
  if (invite.isError) {
    return (
      <div className="empty">
        <h1>Invite not found</h1>
        <p role="alert">{invite.error.message}</p>
        <Link href="/">Go to your groups</Link>
      </div>
    );
  }
  if (invite.data.joined) return <Redirect to={`/groups/${invite.data.id}`} replace />;
  return (
    <div className="empty">
      <h1>Join {invite.data.name}?</h1>
      <p>You will share expenses with {joinNames(invite.data.members)}.</p>
      <ErrorText error={join.error} />
      <button type="button" className="primary" disabled={join.isPending} onClick={() => join.mutate()}>
        Join group
      </button>
    </div>
  );
}
