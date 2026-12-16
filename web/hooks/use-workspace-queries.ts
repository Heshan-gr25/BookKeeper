"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  approveWorkspaceApproval,
  approveWorkspaceJournal,
  cancelWorkspaceApproval,
  cancelWorkspaceJournal,
  postWorkspaceApproval,
  postWorkspaceJournal,
  rejectWorkspaceApproval,
  resubmitWorkspaceApproval,
  listWorkspaceAccounts,
  listWorkspaceApprovals,
  listWorkspaceCustomers,
  listWorkspaceInvoices,
  listWorkspaceJournals,
  getWorkspaceSubscription,
  listWorkspaceTenants,
  listWorkspaceTransactions,
  listWorkspaceUsers,
  submitWorkspaceApproval,
  submitWorkspaceJournal,
} from "@/lib/api/workspace";
import type { PageQuery } from "@/lib/api/types";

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

export function useWorkspaceInvoices(accessToken: string | null, params?: PageQuery) {
  return useQuery({
    queryKey: workspaceKeys.invoices(params),
    queryFn: () => listWorkspaceInvoices(accessToken!, params),
    enabled: Boolean(accessToken),
  });
}

export function useWorkspaceTransactions(accessToken: string | null, params?: PageQuery) {
  return useQuery({
    queryKey: workspaceKeys.transactions(params),
    queryFn: () => listWorkspaceTransactions(accessToken!, params),
    enabled: Boolean(accessToken),
  });
}

export  function useWorkspaceApprovals(accessToken: string | null, enabled = true, branchId?: string) {
  return useQuery({
    queryKey: [...workspaceKeys.approvals(), branchId],
    queryFn: () => listWorkspaceApprovals(accessToken!, branchId),
    enabled: Boolean(accessToken) && enabled,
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
