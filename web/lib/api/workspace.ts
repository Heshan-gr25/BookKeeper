import { ApiError, apiFetch, buildPageQuery } from "./http";
import type {
  ApprovalRequestItem,
  AuditLogItem,
  AuthTenant,
  AuthUser,
  JournalWorkflowResult,
  PageMeta,
  PageQuery,
  SubmitWorkspaceApprovalInput,
  SubscriptionItem,
  WorkspaceAccountItem,
  WorkspaceCustomerItem,
  WorkspaceInvoiceItem,
  WorkspaceJournalItem,
  WorkspaceTransactionItem,
} from "./types";

export function listWorkspaceAuditLogs(
  accessToken: string,
  params?: { event_type?: string; resource_type?: string; limit?: number; offset?: number }
): Promise<{ audit_logs: AuditLogItem[] }> {
  const query = new URLSearchParams();
  if (params?.event_type) query.set("event_type", params.event_type);
  if (params?.resource_type) query.set("resource_type", params.resource_type);
  if (params?.limit !== undefined) query.set("limit", String(params.limit));
  if (params?.offset !== undefined) query.set("offset", String(params.offset));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiFetch<{ audit_logs: AuditLogItem[] }>(`/api/v1/audit-logs${suffix}`, {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

export async function getWorkspaceSubscription(
  accessToken: string, branchId?: string
): Promise<SubscriptionItem | null> {
  try {
    return await apiFetch<SubscriptionItem>("/api/v1/subscriptions/current" + (branchId ? "?tenant_id=" + encodeURIComponent(branchId) : ""), {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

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

function branchQuery(id?: string) { return id ? "?branch_id=" + encodeURIComponent(id) : ""; }

export function listWorkspaceApprovals(
  accessToken: string, branchId?: string
): Promise<{ approvals: ApprovalRequestItem[] }> {
  return apiFetch<{ approvals: ApprovalRequestItem[] }>("/api/v1/approvals" + branchQuery(branchId), {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

function postWorkspaceMutation<TResponse>(
  accessToken: string,
  path: string,
  payload?: unknown
): Promise<TResponse> {
  return apiFetch<TResponse>(path, {
    method: "POST",
    accessToken,
    authScope: "workspace",
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}

export function submitWorkspaceApproval(
  accessToken: string,
  payload: SubmitWorkspaceApprovalInput
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(accessToken, "/api/v1/approvals", payload);
}

export function approveWorkspaceApproval(
  accessToken: string,
  approvalId: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/approve` + branchQuery(branchId)
  );
}

export function rejectWorkspaceApproval(
  accessToken: string,
  approvalId: string,
  reason: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/reject` + branchQuery(branchId),
    { reason }
  );
}

export function postWorkspaceApproval(
  accessToken: string,
  approvalId: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/post` + branchQuery(branchId)
  );
}

export function cancelWorkspaceApproval(
  accessToken: string,
  approvalId: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/cancel` + branchQuery(branchId)
  );
}

export function resubmitWorkspaceApproval(
  accessToken: string,
  approvalId: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/resubmit` + branchQuery(branchId)
  );
}

export function submitWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/submit`
  );
}

export function approveWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/approve`
  );
}

export function postWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/post`
  );
}

export function cancelWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/cancel`
  );
}

export function setWorkspaceTenantStatus(accessToken: string, id: string, status: "active" | "inactive") {
  return apiFetch<AuthTenant>("/api/v1/tenants/" + encodeURIComponent(id) + "/status", {
    method: "PATCH", authScope: "workspace", accessToken, body: JSON.stringify({status}),
  });
}

export function createWorkspaceTenant(token: string, type: "business" | "branch", name: string, parent_id?: string) {
  return postWorkspaceMutation<AuthTenant>(token, "/api/v1/tenants", { type, name, parent_id });
}

export async function submitBranchPayment(token: string, values: Record<string, string>, file: File) {
  const body = new FormData();
  body.append("receipt", file);
  const { receipt_url } = await apiFetch<{ receipt_url: string }>("/api/v1/subscriptions/receipts", {
    method: "POST", accessToken: token, authScope: "workspace", body,
  });
  return postWorkspaceMutation(token, "/api/v1/subscriptions/payments", {
    tenant_id: values.branch, amount_lkr: values.amount, payment_method: "bank_transfer",
    reference_number: values.reference.trim(), period_months: Number(values.months), receipt_url,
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
    send_invitation?: boolean;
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
  tenantId: string, role?: string
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/v1/users/${encodeURIComponent(userId)}/tenant`,
    {
      method: "PATCH",
      accessToken,
      authScope: "workspace",
      body: JSON.stringify({ tenant_id: tenantId, role }),
    }
  );
}
