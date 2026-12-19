"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { approveDailyClose, getDailyCloseSummary, rejectDailyClose, submitDailyClose } from "@/lib/api/workspace";

export function useDailyCloseSummary(token: string | null, tenantID: string | undefined, date: string, enabled = true) {
  return useQuery({
    queryKey: ["workspace", "daily-close", tenantID, date],
    queryFn: enabled && token && tenantID ? () => getDailyCloseSummary(token, date) : skipToken,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function useDailyCloseMutations(token: string | null) {
  const client = useQueryClient();
  const requireToken = () => {
    if (!token) throw new Error("Sign in to record a cash count.");
    return token;
  };
  const invalidate = () => client.invalidateQueries({ queryKey: ["workspace"] });
  const submit = useMutation({
    mutationFn: (payload: { close_date: string; counted_cash: string; notes: string }) => submitDailyClose(requireToken(), payload),
    onSuccess: invalidate,
  });
  const review = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approve" | "reject" }) =>
      decision === "approve" ? approveDailyClose(requireToken(), id) : rejectDailyClose(requireToken(), id),
    onSuccess: invalidate,
  });
  return { submit, review };
}
