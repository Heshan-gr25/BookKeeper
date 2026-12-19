import { apiFetch, apiFetchBlob, buildPageQuery } from "./http";
import type { PageMeta, PageQuery } from "./types";
export type ChequeStatus =
  | "received"
  | "deposited"
  | "clearing"
  | "cleared"
  | "reversal_pending"
  | "dishonoured"
  | "cancelled";
export type ChequeAction =
  "deposit" | "clear" | "dishonour" | "cancel" | "represent" | "reopen";
export interface ChequeItem {
  bank_account_name: string;
  journal_state: string;
  approval_state: string;
  rejection_reason: string;
  id: string;
  invoice_id: string;
  customer_id: string;
  invoice_number: string;
  customer_name: string;
  cheque_number: string;
  bank_name: string;
  bank_code?: string;
  branch_code?: string;
  amount: string;
  received_date: string;
  cheque_date: string;
  deposited_date: string;
  cleared_date: string;
  bank_account_id: string | null;
  payment_request_id: string | null;
  journal_entry_id: string | null;
  reversal_journal_id: string | null;
  status: ChequeStatus;
  notes: string;
}
export interface ReceiveChequePayload {
  request_id: string;
  invoice_id: string;
  cheque_number: string;
  bank_name: string;
  bank_code?: string;
  branch_code?: string;
  amount: string;
  received_date: string;
  cheque_date: string;
  notes: string;
}
export interface ChequeActionPayload {
  request_id: string;
  date: string;
  bank_account_id?: string;
  reason?: string;
}
export function listCheques(token: string, params: PageQuery) {
  return apiFetch<{
    cheques: ChequeItem[];
    pagination: PageMeta;
    pending_amount: string;
    summary: { view: string; count: number; amount: string }[];
  }>(`/api/v1/cheques${buildPageQuery(params)}`, {
    accessToken: token,
    authScope: "workspace",
  });
}
export function receiveCheque(token: string, payload: ReceiveChequePayload) {
  return apiFetch<ChequeItem>("/api/v1/cheques", {
    method: "POST",
    body: JSON.stringify(payload),
    accessToken: token,
    authScope: "workspace",
  });
}
export function actOnCheque(
  token: string,
  id: string,
  action: ChequeAction,
  payload: ChequeActionPayload,
) {
  return apiFetch<ChequeItem>(
    `/api/v1/cheques/${encodeURIComponent(id)}/${action}`,
    {
      method: "POST",
      body: JSON.stringify(payload),
      accessToken: token,
      authScope: "workspace",
    },
  );
}

export interface ChequeEvent {
  before?: Pick<
    ChequeItem,
    "cheque_number" | "bank_name" | "bank_code" | "branch_code" | "received_date" | "cheque_date" | "notes"
  >;
  after?: Omit<CorrectChequePayload, "request_id" | "reason">;
  actor_email: string;
  recorded_at: string;
  id: string;
  action: string;
  date: string;
  reason: string;
  actor_id: string;
  journal_entry_id: string | null;
}
export function listChequeEvents(token: string, id: string, offset: number) {
  return apiFetch<{ events: ChequeEvent[]; pagination: PageMeta }>(
    `/api/v1/cheques/${encodeURIComponent(id)}/events?limit=10&offset=${offset}`,
    { accessToken: token, authScope: "workspace" },
  );
}

export interface ChequeEvidence {
  id: string;
  name: string;
  kind: string;
  media_type: string;
  size: number;
  created_at: string;
  actor_email: string;
}
export interface CorrectChequePayload {
  request_id: string;
  cheque_number: string;
  bank_name: string;
  bank_code?: string;
  branch_code?: string;
  received_date: string;
  cheque_date: string;
  notes: string;
  reason: string;
}
export function getCheque(token: string, id: string) {
  return apiFetch<ChequeItem>(`/api/v1/cheques/${encodeURIComponent(id)}`, {
    accessToken: token,
    authScope: "workspace",
  });
}
export function getChequePDF(
  token: string,
  id: string,
  kind: "receipt" | "deposit",
) {
  return apiFetchBlob(
    `/api/v1/cheques/${encodeURIComponent(id)}/documents/${kind}.pdf`,
    { accessToken: token, authScope: "workspace", cache: "no-store" },
  );
}
export function correctCheque(
  token: string,
  id: string,
  payload: CorrectChequePayload,
) {
  return apiFetch<ChequeItem>(
    `/api/v1/cheques/${encodeURIComponent(id)}/correct`,
    {
      accessToken: token,
      authScope: "workspace",
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}
export function listChequeEvidence(token: string, id: string) {
  return apiFetch<{ evidence: ChequeEvidence[] }>(
    `/api/v1/cheques/${encodeURIComponent(id)}/evidence`,
    { accessToken: token, authScope: "workspace" },
  );
}
export function uploadChequeEvidence(
  token: string,
  id: string,
  file: File,
  kind: string,
) {
  const form = new FormData();
  form.append("file", file);
  form.append("kind", kind);
  return apiFetch<void>(`/api/v1/cheques/${encodeURIComponent(id)}/evidence`, {
    accessToken: token,
    authScope: "workspace",
    method: "POST",
    body: form,
  });
}
export function downloadChequeEvidence(
  token: string,
  id: string,
  evidence: string,
) {
  return apiFetchBlob(
    `/api/v1/cheques/${encodeURIComponent(id)}/evidence/${encodeURIComponent(evidence)}`,
    { accessToken: token, authScope: "workspace", cache: "no-store" },
  );
}
export function exportCheques(token: string, params: PageQuery) {
  return apiFetchBlob(`/api/v1/cheques/export.csv${buildPageQuery(params)}`, {
    accessToken: token,
    authScope: "workspace",
    cache: "no-store",
  });
}
