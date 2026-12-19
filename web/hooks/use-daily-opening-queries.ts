"use client";

import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getDailyCashOpening,
  reviewDailyCashOpening,
  submitDailyCashOpening,
  type SubmitDailyCashOpeningPayload,
} from "@/lib/api/workspace";

export const dailyOpeningKey = (tenantID: string | undefined, date: string) =>
  ["workspace", "daily-opening", tenantID, date] as const;

export function useDailyCashOpening(
  token: string | null,
  tenantID: string | undefined,
  date: string,
  poll = false,
) {
  return useQuery({
    queryKey: dailyOpeningKey(tenantID, date),
    refetchInterval: poll ? 30_000 : false,
    queryFn:
      token && tenantID ? () => getDailyCashOpening(token, date) : skipToken,
  });
}

export function useDailyCashOpeningMutations(
  token: string | null,
  _tenantID: string | undefined,
) {
  const client = useQueryClient();
  const invalidate = () =>
    client.invalidateQueries({ queryKey: ["workspace"] });
  const submit = useMutation({
    mutationFn: (payload: SubmitDailyCashOpeningPayload) => {
      if (!token) throw new Error("Sign in to start the day");
      return submitDailyCashOpening(token, payload);
    },
    onSuccess: invalidate,
  });
  const review = useMutation({
    mutationFn: ({
      id,
      decision,
    }: {
      id: string;
      decision: "approve" | "reject";
    }) => {
      if (!token) throw new Error("Sign in to review the count");
      return reviewDailyCashOpening(token, id, decision);
    },
    onSuccess: invalidate,
  });
  return { submit, review };
}
