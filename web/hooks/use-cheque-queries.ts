"use client";
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getCheque,
  correctCheque,
  listChequeEvidence,
  uploadChequeEvidence,
  type CorrectChequePayload,
  listCheques,
  listChequeEvents,
  receiveCheque,
  actOnCheque,
  type ReceiveChequePayload,
  type ChequeAction,
  type ChequeActionPayload,
} from "@/lib/api/cheques";
import type { PageQuery } from "@/lib/api/types";
export function useCheques(
  token: string | null,
  tenant: string | undefined,
  params: PageQuery,
) {
  return useQuery({
    queryKey: ["workspace", "cheques", tenant, params],
    queryFn: token && tenant ? () => listCheques(token, params) : skipToken,
  });
}
export function useChequeMutations(token: string | null) {
  const client = useQueryClient();
  const invalidate = () =>
    client.invalidateQueries({ queryKey: ["workspace"] });
  const receive = useMutation({
    mutationFn: (payload: ReceiveChequePayload) => {
      if (!token) throw new Error("Session unavailable");
      return receiveCheque(token, payload);
    },
    onSuccess: invalidate,
  });
  const action = useMutation({
    mutationFn: ({
      id,
      action,
      payload,
    }: {
      id: string;
      action: ChequeAction;
      payload: ChequeActionPayload;
    }) => {
      if (!token) throw new Error("Session unavailable");
      return actOnCheque(token, id, action, payload);
    },
    onSuccess: invalidate,
  });
  return { receive, action };
}

export function useChequeEvents(
  token: string | null,
  tenant: string | undefined,
  id: string | undefined,
  offset: number,
) {
  return useQuery({
    queryKey: ["workspace", "cheque-events", tenant, id, offset],
    queryFn:
      token && tenant && id
        ? () => listChequeEvents(token, id, offset)
        : skipToken,
  });
}

export function useChequeDetail(
  token: string | null,
  tenant: string | undefined,
  id: string | undefined,
) {
  return useQuery({
    queryKey: ["workspace", "cheques", "detail", tenant, id],
    queryFn: token && id ? () => getCheque(token, id) : skipToken,
  });
}
export function useChequeEvidence(
  token: string | null,
  tenant: string | undefined,
  id: string | undefined,
) {
  return useQuery({
    queryKey: ["workspace", "cheques", "evidence", tenant, id],
    queryFn: token && id ? () => listChequeEvidence(token, id) : skipToken,
  });
}
export function useCorrectCheque(token: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: CorrectChequePayload;
    }) => {
      if (!token) throw new Error("Session unavailable");
      return correctCheque(token, id, payload);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["workspace"] }),
  });
}
export function useUploadChequeEvidence(token: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      file,
      kind,
    }: {
      id: string;
      file: File;
      kind: string;
    }) => {
      if (!token) throw new Error("Session unavailable");
      return uploadChequeEvidence(token, id, file, kind);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["workspace"] }),
  });
}
