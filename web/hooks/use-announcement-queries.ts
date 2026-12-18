"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { acknowledgeBroadcast, listPinnedAnnouncements } from "@/lib/api/communications";
import { getCurrentAccessToken } from "@/lib/api/tokens";

export function useAnnouncements(token: string, scope: "workspace" | "admin", identity: string) {
  const client = useQueryClient();
  const key = ["pinned-announcements", scope, identity];
  const query = useQuery({ queryKey: key, queryFn: () => listPinnedAnnouncements(getCurrentAccessToken(scope, token), scope), enabled: Boolean(token), staleTime: 30_000, refetchInterval: 60_000 });
  const acknowledge = useMutation({ mutationFn: (id: string) => acknowledgeBroadcast(token, id, scope), onSuccess: () => client.invalidateQueries({ queryKey: ["pinned-announcements", scope] }) });
  return { query, acknowledge };
}
