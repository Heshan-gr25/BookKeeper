import { apiFetch, buildPageQuery } from "./http";
import type {
  ApprovalRequestItem,
  AuthTenant,
  AuthUser,
  PageMeta,
  PageQuery,
  WorkspaceAccountItem,
  WorkspaceCustomerItem,
  WorkspaceInvoiceItem,
  WorkspaceJournalItem,
  WorkspaceTransactionItem,
} from "./types";

export function listWorkspaceAccounts(
  accessToken: string,
  params?: PageQuery
): Promise<{ accounts: WorkspaceAccountItem[]; pagination?: PageMeta }> {
  return apiFetch<{ accounts: WorkspaceAccountItem[]; pagination?: PageMeta }>(
    `/api/v1/accounts${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceJournals(
  accessToken: string,
  params?: PageQuery
): Promise<{ journals: WorkspaceJournalItem[]; pagination?: PageMeta }> {
  return apiFetch<{ journals: WorkspaceJournalItem[]; pagination?: PageMeta }>(
    `/api/v1/journals${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceCustomers(
  accessToken: string,
  params?: PageQuery
): Promise<{ customers: WorkspaceCustomerItem[]; pagination?: PageMeta }> {
  return apiFetch<{ customers: WorkspaceCustomerItem[]; pagination?: PageMeta }>(
    `/api/v1/customers${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceInvoices(
  accessToken: string,
  params?: PageQuery
): Promise<{ invoices: WorkspaceInvoiceItem[]; pagination?: PageMeta }> {
  return apiFetch<{ invoices: WorkspaceInvoiceItem[]; pagination?: PageMeta }>(
    `/api/v1/invoices${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceTransactions(
  accessToken: string,
  params?: PageQuery
): Promise<{ transactions: WorkspaceTransactionItem[]; pagination?: PageMeta }> {
  return apiFetch<{ transactions: WorkspaceTransactionItem[]; pagination?: PageMeta }>(
    `/api/v1/transactions${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceApprovals(
  accessToken: string
): Promise<{ approvals: ApprovalRequestItem[] }> {
  return apiFetch<{ approvals: ApprovalRequestItem[] }>("/api/v1/approvals", {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

export function listWorkspaceTenants(
  accessToken: string
): Promise<{ tenants: AuthTenant[] }> {
  return apiFetch<{ tenants: AuthTenant[] }>("/api/v1/tenants", {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

export function listWorkspaceUsers(
  accessToken: string
): Promise<{ users: AuthUser[] }> {
  return apiFetch<{ users: AuthUser[] }>("/api/v1/users", {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

export function workspaceCreateUser(
  accessToken: string,
  payload: {
    email: string;
    password: string;
    role: string;
    tenant_id?: string;
  }
): Promise<AuthUser> {
  return apiFetch<AuthUser>("/api/v1/users", {
    method: "POST",
    accessToken,
    authScope: "workspace",
    body: JSON.stringify(payload),
  });
}

export function workspaceUpdateUserStatus(
  accessToken: string,
  userId: string,
  status: "active" | "inactive"
): Promise<AuthUser> {
  return apiFetch<AuthUser>(`/api/v1/users/${encodeURIComponent(userId)}/status`, {
    method: "PATCH",
    accessToken,
    authScope: "workspace",
    body: JSON.stringify({ status }),
  });
}

export function workspaceUpdateUserRole(
  accessToken: string,
  userId: string,
  role: string
): Promise<AuthUser> {
  return apiFetch<AuthUser>(`/api/v1/users/${encodeURIComponent(userId)}/role`, {
    method: "PATCH",
    accessToken,
    authScope: "workspace",
    body: JSON.stringify({ role }),
  });
}

export function workspaceResetUserPassword(
  accessToken: string,
  userId: string,
  newPassword: string
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/v1/users/${encodeURIComponent(userId)}/reset-password`,
    {
      method: "POST",
      accessToken,
      authScope: "workspace",
      body: JSON.stringify({ new_password: newPassword }),
    }
  );
}

export function workspaceReassignUserTenant(
  accessToken: string,
  userId: string,
  tenantId: string
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/v1/users/${encodeURIComponent(userId)}/tenant`,
    {
      method: "PATCH",
      accessToken,
      authScope: "workspace",
      body: JSON.stringify({ tenant_id: tenantId }),
    }
  );
}
