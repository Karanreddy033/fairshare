import type { ActivityPage, Group, GroupSummary, User } from "@fairshare/shared";
import {
  infiniteQueryOptions,
  MutationCache,
  QueryCache,
  QueryClient,
  queryOptions,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function request<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...(body !== undefined && {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new Error("Could not reach FairShare. Check your connection and try again.");
  }
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (!res.ok)
    throw new ApiError(res.status, data?.error ?? "FairShare is not responding. Please try again soon.");
  return data as T;
}

/** A random id that also works on plain HTTP, where crypto.randomUUID is missing. */
export const newRequestId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async () => (await request<{ user: User | null }>("GET", "/session")).user,
  staleTime: Number.POSITIVE_INFINITY,
});

export const groupsQuery = queryOptions({
  queryKey: ["groups"],
  queryFn: () => request<GroupSummary[]>("GET", "/groups"),
});

export const groupQuery = (id: number) =>
  queryOptions({ queryKey: ["groups", id], queryFn: () => request<Group>("GET", `/groups/${id}`) });

export const activityQuery = (id: number) =>
  infiniteQueryOptions({
    queryKey: ["groups", id, "activity"],
    queryFn: ({ pageParam }) =>
      request<ActivityPage>(
        "GET",
        `/groups/${id}/activity${pageParam ? `?after=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    initialPageParam: "",
    getNextPageParam: (page) => page.next,
  });

/** Show the sign-in page and forget everything loaded for the account that just left. */
export function endSession(client: QueryClient) {
  client.setQueryData(sessionQuery.queryKey, null);
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionQuery.queryKey[0] });
}

export function createQueryClient(): QueryClient {
  const signOutIfExpired = (error: Error) => {
    if (error instanceof ApiError && error.status === 401 && client.getQueryData(sessionQuery.queryKey)) {
      endSession(client);
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: signOutIfExpired }),
    mutationCache: new MutationCache({
      onError: signOutIfExpired,
      // Every change can move balances, and a refused one means the screen is out of date.
      onSettled: () => client.invalidateQueries({ queryKey: groupsQuery.queryKey }),
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status < 500),
      },
    },
  });
  return client;
}

const RECONNECT_MS = 4_000;

/** Refetch a group as soon as anyone changes it. Pauses while the tab is hidden. */
export function useLiveUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    let source: EventSource | undefined;
    let timer: number | undefined;
    let missedSome = false;

    const connect = () => {
      source = new EventSource("/api/events");
      source.onopen = () => {
        if (missedSome) void client.invalidateQueries({ queryKey: groupsQuery.queryKey });
        missedSome = true;
      };
      source.onmessage = (event) => {
        const { groupId } = JSON.parse(event.data) as { groupId: number };
        void client.invalidateQueries({ queryKey: groupsQuery.queryKey, exact: true });
        void client.invalidateQueries({ queryKey: groupQuery(groupId).queryKey });
      };
      source.onerror = () => {
        // The browser retries dropped connections itself, but gives up after an error response.
        if (source?.readyState !== EventSource.CLOSED) return;
        void client.invalidateQueries({ queryKey: sessionQuery.queryKey });
        timer = window.setTimeout(connect, RECONNECT_MS);
      };
    };
    const disconnect = () => {
      window.clearTimeout(timer);
      source?.close();
    };
    const follow = () => (document.visibilityState === "visible" ? connect() : disconnect());

    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      disconnect();
    };
  }, [client]);
}
