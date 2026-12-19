"use client";
import {getChequePDF} from "@/lib/api/cheques";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getWorkspaceVoucher,
  getWorkspaceInvoicePDF,
  approveWorkspaceApproval,
  approveWorkspaceJournal,
  cancelWorkspaceApproval,
  cancelWorkspaceInvoice,
  cancelWorkspaceJournal,
  createWorkspaceAccount,
  createWorkspaceCustomer,
  createWorkspaceInvoice,
  createWorkspaceJournal,
  createWorkspaceTransaction,
  postWorkspaceApproval,
  postWorkspaceJournal,
  recordWorkspaceInvoicePayment,
  rejectWorkspaceApproval,
  rejectWorkspaceJournal,
  resubmitWorkspaceApproval,
  reverseWorkspaceJournal,
  sendWorkspaceInvoice,
  listWorkspaceAccounts,
  listWorkspaceApprovals,
  listWorkspaceBooks,
  listWorkspaceCustomers,
  listWorkspaceInvoices,
  listWorkspaceJournals,
  getWorkspaceSubscription,
  getCashFlowReport,
  listWorkspaceTenants,
  listWorkspaceTransactions,
  listWorkspaceUsers,
  submitWorkspaceApproval,
  submitWorkspaceJournal,
  updateWorkspaceAccount,
  updateWorkspaceCustomer,
  type CreateAccountPayload,
  type CreateCustomerPayload,
  type CreateInvoicePayload,
  type CreateJournalPayload,
  type CreateTransactionPayload,
} from "@/lib/api/workspace";
import type { PageQuery } from "@/lib/api/types";
import { apiFetch } from "@/lib/api/http";

export const workspaceKeys = {
  all: ["workspace"] as const,
  accounts: (params?: PageQuery) => [...workspaceKeys.all, "accounts", params ?? {}] as const,
  journals: (params?: PageQuery) => [...workspaceKeys.all, "journals", params ?? {}] as const,
  customers: (params?: PageQuery) => [...workspaceKeys.all, "customers", params ?? {}] as const,
  invoices: (params?: PageQuery) => [...workspaceKeys.all, "invoices", params ?? {}] as const,
  transactions: (params?: PageQuery) => [...workspaceKeys.all, "transactions", params ?? {}] as const,
  approvals: () => [...workspaceKeys.all, "approvals"] as const,
  subscription: () => [...workspaceKeys.all, "subscription"] as const,
  tenants: () => [...workspaceKeys.all, "tenants"] as const,
  users: () => [...workspaceKeys.all, "users"] as const,
};

export function useWorkspaceAccounts(accessToken: string | null, params?: PageQuery) {
  return useQuery({
    queryKey: workspaceKeys.accounts(params),
    queryFn: () => listWorkspaceAccounts(accessToken!, params),
    enabled: Boolean(accessToken),
  });
}

export function useWorkspaceJournals(accessToken: string | null, params?: PageQuery) {
  return useQuery({
    queryKey: workspaceKeys.journals(params),
    queryFn: () => listWorkspaceJournals(accessToken!, params),
    enabled: Boolean(accessToken),
  });
}

export function useWorkspaceCustomers(accessToken: string | null, params?: PageQuery) {
  return useQuery({
    queryKey: workspaceKeys.customers(params),
    queryFn: () => listWorkspaceCustomers(accessToken!, params),
    enabled: Boolean(accessToken),
  });
}

const LIVE_REGISTER_POLL_OPTIONS = {
  staleTime: 10_000,
  refetchOnWindowFocus: true,
  refetchInterval: 15_000,
  refetchIntervalInBackground: false,
} as const;

export function useWorkspaceInvoices(accessToken: string | null, params?: PageQuery) {
  return useQuery({
    queryKey: workspaceKeys.invoices(params),
    queryFn: () => listWorkspaceInvoices(accessToken!, params),
    enabled: Boolean(accessToken),
    ...LIVE_REGISTER_POLL_OPTIONS,
  });
}

export type FinancialOverview = { invoice_count: number; pending_cheques: string; outstanding: string; total_billed: string; total_paid: string };

/** Branch-wide invoice totals, excluding drafts and cancelled invoices. */
export function useFinancialOverview(token: string | null, tenant: string | undefined) {
  return useQuery({
    queryKey: [...workspaceKeys.all, "financial-overview", tenant],
    queryFn: token && tenant ? () => apiFetch<FinancialOverview>("/api/v1/financial-overview", { accessToken: token, authScope: "workspace" }) : skipToken,
    refetchOnWindowFocus: true,
  });
}

export function useWorkspaceTransactions(accessToken: string | null, params?: Parameters<typeof listWorkspaceTransactions>[1], scope?: string) {
  return useQuery({
    queryKey: [...workspaceKeys.transactions(params), scope],
    queryFn: () => listWorkspaceTransactions(accessToken!, params),
    enabled: Boolean(accessToken),
    ...LIVE_REGISTER_POLL_OPTIONS,
  });
}

export function usePendingJournalCount(token: string | null, scope: string) {
  return useQuery({
    queryKey: [...workspaceKeys.all, "journals", "pending-count", scope],
    queryFn: token ? () => listWorkspaceJournals(token, {status: "pending_approval", limit: 1, offset: 0}) : skipToken,
  });
}

export function usePostedBookFlow(token: string | null, scope: string, from: string, to: string) {
  return useQuery({
    queryKey: [...workspaceKeys.all, "posted-flow", scope, from, to],
    queryFn: token ? () => getCashFlowReport(token, from, to) : skipToken,
  });
}

export function useWorkspaceApprovals(accessToken: string | null, enabled = true, branchId?: string) {
  return useQuery({
    queryKey: [...workspaceKeys.approvals(), branchId],
    queryFn: () => listWorkspaceApprovals(accessToken!, branchId),
    enabled: Boolean(accessToken) && enabled,
    ...LIVE_REGISTER_POLL_OPTIONS,
  });
}

export function useWorkspaceSubscription(accessToken: string | null, branchId?: string) {
  return useQuery({
    queryKey: [...workspaceKeys.subscription(), branchId],
    queryFn: () => {
      if (!accessToken) throw new Error("Workspace session is unavailable.");
      return getWorkspaceSubscription(accessToken, branchId);
    },
    enabled: Boolean(accessToken),
  });
}

function useWorkspaceWorkflowMutation<TVariables, TResult>(
  accessToken: string | null,
  mutationFn: (token: string, variables: TVariables) => Promise<TResult>
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: TVariables) => {
      if (!accessToken) throw new Error("Workspace session is unavailable.");
      return mutationFn(accessToken, variables);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspaceKeys.all }),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.approvals() }),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.journals() }),
      ]);
    },
  });
}

export function useSubmitWorkspaceApprovalMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, submitWorkspaceApproval);
}

export function useApproveWorkspaceApprovalMutation(accessToken: string | null, branchId?: string) {
  return useWorkspaceWorkflowMutation(accessToken, (token, approvalId: string) =>
    approveWorkspaceApproval(token, approvalId, branchId)
  );
}

export function useRejectWorkspaceApprovalMutation(accessToken: string | null, branchId?: string) {
  return useWorkspaceWorkflowMutation(
    accessToken,
    (token, variables: { approvalId: string; reason: string }) =>
      rejectWorkspaceApproval(token, variables.approvalId, variables.reason, branchId)
  );
}

export function usePostWorkspaceApprovalMutation(accessToken: string | null, branchId?: string) {
  return useWorkspaceWorkflowMutation(accessToken, (token, approvalId: string) =>
    postWorkspaceApproval(token, approvalId, branchId)
  );
}

export function useCancelWorkspaceApprovalMutation(accessToken: string | null, branchId?: string) {
  return useWorkspaceWorkflowMutation(accessToken, (token, approvalId: string) =>
    cancelWorkspaceApproval(token, approvalId, branchId)
  );
}

export function useResubmitWorkspaceApprovalMutation(accessToken: string | null, branchId?: string) {
  return useWorkspaceWorkflowMutation(accessToken, (token, approvalId: string) =>
    resubmitWorkspaceApproval(token, approvalId, branchId)
  );
}

export function useSubmitWorkspaceJournalMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, journalId: string) =>
    submitWorkspaceJournal(token, journalId)
  );
}

export function useApproveWorkspaceJournalMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, journalId: string) =>
    approveWorkspaceJournal(token, journalId)
  );
}

export function usePostWorkspaceJournalMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, journalId: string) =>
    postWorkspaceJournal(token, journalId)
  );
}

export function useCancelWorkspaceJournalMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, journalId: string) =>
    cancelWorkspaceJournal(token, journalId)
  );
}

export function useRejectWorkspaceJournalMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(
    accessToken,
    (token, input: { journalId: string; reason: string }) =>
      rejectWorkspaceJournal(token, input.journalId, input.reason)
  );
}

export function useReverseWorkspaceJournalMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, journalId: string) =>
    reverseWorkspaceJournal(token, journalId)
  );
}

export function useCreateWorkspaceJournalMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, payload: CreateJournalPayload) =>
    createWorkspaceJournal(token, payload)
  );
}

export function useCreateWorkspaceTransactionMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, payload: CreateTransactionPayload) =>
    createWorkspaceTransaction(token, payload)
  );
}

export function useCreateWorkspaceCustomerMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, payload: CreateCustomerPayload) =>
    createWorkspaceCustomer(token, payload)
  );
}

export function useUpdateWorkspaceCustomerMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(
    accessToken,
    (
      token,
      input: {
        customerId: string;
        is_active?: boolean;
        name?: string;
        email?: string;
        phone?: string;
        credit_limit?: string;
      }
    ) =>
      updateWorkspaceCustomer(token, input.customerId, {
        is_active: input.is_active,
        name: input.name,
        email: input.email,
        phone: input.phone,
        credit_limit: input.credit_limit,
      })
  );
}

export function useCreateWorkspaceInvoiceMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, payload: CreateInvoicePayload) =>
    createWorkspaceInvoice(token, payload)
  );
}

export function useSendWorkspaceInvoiceMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, invoiceId: string) =>
    sendWorkspaceInvoice(token, invoiceId)
  );
}

export function useCancelWorkspaceInvoiceMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, invoiceId: string) =>
    cancelWorkspaceInvoice(token, invoiceId)
  );
}

export function useRecordWorkspaceInvoicePaymentMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(
    accessToken,
    (token, input: { invoiceId: string; amount: string; payment_date: string; payment_method?: string; reference?: string; notes?: string; request_id?: string }) =>
      recordWorkspaceInvoicePayment(token, input.invoiceId, {
        amount: input.amount,
        payment_date: input.payment_date,
        payment_method: input.payment_method,
        reference: input.reference,
        notes: input.notes,
        request_id: input.request_id,
      })
  );
}

export function useWorkspaceBooks(accessToken: string | null) {
  return useQuery({
    queryKey: ["workspace", "books"],
    queryFn: () => listWorkspaceBooks(accessToken!),
    enabled: Boolean(accessToken),
  });
}

export function useCreateWorkspaceAccountMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(accessToken, (token, payload: CreateAccountPayload) =>
    createWorkspaceAccount(token, payload)
  );
}

export function useUpdateWorkspaceAccountMutation(accessToken: string | null) {
  return useWorkspaceWorkflowMutation(
    accessToken,
    (token, input: { accountId: string; name?: string; is_active?: boolean }) =>
      updateWorkspaceAccount(token, input.accountId, {
        name: input.name,
        is_active: input.is_active,
      })
  );
}

export function useWorkspaceTenants(accessToken: string | null) {
  return useQuery({
    queryKey: workspaceKeys.tenants(),
    queryFn: () => listWorkspaceTenants(accessToken!),
    enabled: Boolean(accessToken),
  });
}

export function useWorkspaceUsers(accessToken: string | null) {
  return useQuery({
    queryKey: workspaceKeys.users(),
    queryFn: () => listWorkspaceUsers(accessToken!),
    enabled: Boolean(accessToken),
  });
}

export function useWorkspacePDFMutation(accessToken: string | null, kind: "voucher" | "invoice" | "cheque-receipt" | "cheque-deposit") {
 return useMutation({mutationFn: (id: string) => {
  if (!accessToken) throw new Error("Please sign in again.");
  if(kind==="cheque-receipt"||kind==="cheque-deposit")return getChequePDF(accessToken,id,kind==="cheque-receipt"?"receipt":"deposit");
  return kind === "invoice" ? getWorkspaceInvoicePDF(accessToken,id) : getWorkspaceVoucher(accessToken,id);
 }});
}
