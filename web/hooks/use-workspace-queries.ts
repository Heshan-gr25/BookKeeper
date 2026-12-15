"use client";

import { useQuery } from "@tanstack/react-query";
import {
  listWorkspaceAccounts,
  listWorkspaceApprovals,
  listWorkspaceCustomers,
  listWorkspaceInvoices,
  listWorkspaceJournals,
  listWorkspaceTenants,
  listWorkspaceTransactions,
  listWorkspaceUsers,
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

export function useWorkspaceApprovals(accessToken: string | null) {
  return useQuery({
    queryKey: workspaceKeys.approvals(),
    queryFn: () => listWorkspaceApprovals(accessToken!),
    enabled: Boolean(accessToken),
  });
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
