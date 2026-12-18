import { apiFetch, buildPageQuery } from "./http";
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
  "deposit" | "clear" | "dishonour" | "cancel" | "represent";
export interface ChequeItem {
  id: string;
  invoice_id: string;
  customer_id: string;
  invoice_number: string;
  customer_name: string;
  cheque_number: string;
  bank_name: string;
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
