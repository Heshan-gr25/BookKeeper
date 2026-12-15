import { appConfig } from "../config";
import { apiFetch } from "./http";
import type {
  AdminSubscriptionSummary,
  AuditLogItem,
  AuthTenant,
  AuthUser,
  SubscriptionItem,
  SubscriptionPaymentItem,
  SubscriptionPlanItem,
  TenantInspectResponse,
} from "./types";

export function adminListFirms(accessToken: string): Promise<{ firms: AuthTenant[] }> {
  return apiFetch<{ firms: AuthTenant[] }>("/api/v1/admin/firms", {
    accessToken,
    authScope: "admin",
    cache: "no-store",
  });
}

export function adminInspectTenant(
  accessToken: string,
  tenantId: string
): Promise<TenantInspectResponse> {
  return apiFetch<TenantInspectResponse>(
    `/api/v1/admin/tenants/${encodeURIComponent(tenantId)}/inspect`,
    {
      accessToken,
      authScope: "admin",
      cache: "no-store",
    }
  );
}

export function adminUpdateTenantNodeStatus(
  accessToken: string,
  tenantId: string,
  status: "active" | "suspended" | "inactive"
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/v1/admin/tenants/${encodeURIComponent(tenantId)}/status`,
    {
      method: "PATCH",
      accessToken,
      authScope: "admin",
      body: JSON.stringify({ status }),
    }
  );
}

export function adminCreateFirm(
  accessToken: string,
  companyName: string,
  domain: string,
  email: string,
  password: string
): Promise<{ tenant: AuthTenant; user: AuthUser }> {
  return apiFetch<{ tenant: AuthTenant; user: AuthUser }>("/api/v1/admin/firms", {
    method: "POST",
    accessToken,
    authScope: "admin",
    body: JSON.stringify({ company_name: companyName, domain, email, password }),
  });
}

export function adminListUsers(accessToken: string): Promise<{ users: AuthUser[] }> {
  return apiFetch<{ users: AuthUser[] }>("/api/v1/admin/users", {
    accessToken,
    authScope: "admin",
    cache: "no-store",
  });
}

export function adminCreateUser(
  accessToken: string,
  payload: {
    tenant_id: string;
    email: string;
    password: string;
    role: string;
  }
): Promise<{ user: AuthUser }> {
  return apiFetch<{ user: AuthUser }>("/api/v1/admin/users", {
    method: "POST",
    accessToken,
    authScope: "admin",
    body: JSON.stringify(payload),
  });
}

export function adminUpdateUserRole(
  accessToken: string,
  userId: string,
  role: string
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(`/api/v1/users/${encodeURIComponent(userId)}/role`, {
    method: "PATCH",
    accessToken,
    authScope: "admin",
    body: JSON.stringify({ role }),
  });
}

export function adminResetUserPassword(
  accessToken: string,
  userId: string,
  newPassword: string
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/reset-password`,
    {
      method: "POST",
      accessToken,
      authScope: "admin",
      body: JSON.stringify({ new_password: newPassword }),
    }
  );
}

export function adminUpdateTenantStatus(
  accessToken: string,
  tenantId: string,
  status: "active" | "inactive" | "suspended"
): Promise<AuthTenant> {
  return apiFetch<AuthTenant>(`/api/v1/tenants/${tenantId}/status`, {
    method: "PATCH",
    accessToken,
    authScope: "admin",
    body: JSON.stringify({ status }),
  });
}

export function adminUpdateUserStatus(
  accessToken: string,
  userId: string,
  status: "active" | "inactive"
): Promise<AuthUser> {
  return apiFetch<AuthUser>(`/api/v1/users/${userId}/status`, {
    method: "PATCH",
    accessToken,
    authScope: "admin",
    body: JSON.stringify({ status }),
  });
}

export function adminListAuditLogs(
  accessToken: string,
  params?: { event_type?: string; resource_type?: string; limit?: number; offset?: number }
): Promise<{ audit_logs: AuditLogItem[] }> {
  const qs = new URLSearchParams();
  if (params?.event_type) qs.set("event_type", params.event_type);
  if (params?.resource_type) qs.set("resource_type", params.resource_type);
  if (params?.limit) qs.set("limit", String(params.limit));
  if (params?.offset) qs.set("offset", String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<{ audit_logs: AuditLogItem[] }>(`/api/v1/audit-logs${suffix}`, {
    accessToken,
    authScope: "admin",
    cache: "no-store",
  });
}

export async function adminExportAuditLogsCsv(
  accessToken: string,
  params?: { event_type?: string; resource_type?: string }
): Promise<Blob> {
  const qs = new URLSearchParams({ format: "csv", limit: "500" });
  if (params?.event_type) qs.set("event_type", params.event_type);
  if (params?.resource_type) qs.set("resource_type", params.resource_type);
  const res = await fetch(`${appConfig.apiUrl}/api/v1/audit-logs?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`);
  }
  return res.blob();
}

export function adminListExpiringSubscriptions(
  accessToken: string,
  days = 30
): Promise<{ subscriptions: SubscriptionItem[] }> {
  return apiFetch<{ subscriptions: SubscriptionItem[] }>(
    `/api/v1/subscriptions/expiring?days=${days}`,
    {
      accessToken,
      authScope: "admin",
      cache: "no-store",
    }
  );
}

export function adminListSubscriptions(
  accessToken: string
): Promise<{ subscriptions: AdminSubscriptionSummary[] }> {
  return apiFetch<{ subscriptions: AdminSubscriptionSummary[] }>("/api/v1/subscriptions", {
    accessToken,
    authScope: "admin",
    cache: "no-store",
  });
}

export function adminGetSubscription(
  accessToken: string,
  tenantId: string
): Promise<SubscriptionItem> {
  return apiFetch<SubscriptionItem>(
    `/api/v1/subscriptions/current?tenant_id=${encodeURIComponent(tenantId)}`,
    {
      accessToken,
      authScope: "admin",
      cache: "no-store",
    }
  );
}

export function adminListSubscriptionPayments(
  accessToken: string,
  tenantId: string
): Promise<{ payments: SubscriptionPaymentItem[] }> {
  return apiFetch<{ payments: SubscriptionPaymentItem[] }>(
    `/api/v1/subscriptions/payments?tenant_id=${encodeURIComponent(tenantId)}`,
    {
      accessToken,
      authScope: "admin",
      cache: "no-store",
    }
  );
}

export function adminUpsertSubscription(
  accessToken: string,
  payload: {
    tenant_id: string;
    plan: string;
    status?: "active" | "past_due" | "expired" | "cancelled" | "suspended";
    monthly_price_lkr?: string;
    period_days?: number;
  }
): Promise<SubscriptionItem> {
  return apiFetch<SubscriptionItem>("/api/v1/subscriptions", {
    method: "PUT",
    accessToken,
    authScope: "admin",
    body: JSON.stringify(payload),
  });
}

export function listSubscriptionPlans(
  accessToken: string,
  includeAll = false
): Promise<{ plans: SubscriptionPlanItem[] }> {
  const qs = includeAll ? "?all=true" : "";
  return apiFetch<{ plans: SubscriptionPlanItem[] }>(`/api/v1/subscriptions/plans${qs}`, {
    accessToken,
    authScope: "admin",
    cache: "no-store",
  });
}

export function adminUpsertSubscriptionPlan(
  accessToken: string,
  payload: {
    id: string;
    label: string;
    price_lkr: string;
    billing_model: "per_branch" | "flat" | "custom";
    summary: string;
    is_active?: boolean;
    sort_order?: number;
  }
): Promise<{ plan: SubscriptionPlanItem }> {
  return apiFetch<{ plan: SubscriptionPlanItem }>("/api/v1/subscriptions/plans", {
    method: "POST",
    accessToken,
    authScope: "admin",
    body: JSON.stringify(payload),
  });
}

export async function uploadSubscriptionReceipt(
  accessToken: string,
  file: File
): Promise<{ receipt_url: string; filename: string }> {
  const form = new FormData();
  form.append("receipt", file);
  const res = await fetch(`${appConfig.apiUrl}/api/v1/subscriptions/receipts`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
  });
  if (!res.ok) {
    let message = `Upload failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<{ receipt_url: string; filename: string }>;
}

export function adminRecordSubscriptionPayment(
  accessToken: string,
  payload: {
    tenant_id: string;
    amount_lkr: string;
    payment_method: string;
    reference_number: string;
    receipt_url?: string;
    period_months: number;
  }
): Promise<{ subscription: SubscriptionItem; payment: SubscriptionPaymentItem }> {
  return apiFetch<{ subscription: SubscriptionItem; payment: SubscriptionPaymentItem }>(
    "/api/v1/subscriptions/payments",
    {
      method: "POST",
      accessToken,
      authScope: "admin",
      body: JSON.stringify(payload),
    }
  );
}

export function adminUpdateSubscriptionStatus(
  accessToken: string,
  tenantId: string,
  status: "active" | "suspended" | "cancelled"
): Promise<SubscriptionItem> {
  return apiFetch<SubscriptionItem>("/api/v1/subscriptions/status", {
    method: "PATCH",
    accessToken,
    authScope: "admin",
    body: JSON.stringify({ tenant_id: tenantId, status }),
  });
}

export function adminVerifySubscriptionPayment(
  accessToken: string,
  paymentId: string,
  tenantId: string
): Promise<{ subscription: SubscriptionItem; payment: SubscriptionPaymentItem }> {
  return apiFetch<{ subscription: SubscriptionItem; payment: SubscriptionPaymentItem }>(
    `/api/v1/subscriptions/payments/${paymentId}/verify`,
    {
      method: "POST",
      accessToken,
      authScope: "admin",
      body: JSON.stringify({ tenant_id: tenantId }),
    }
  );
}

export function adminRejectSubscriptionPayment(
  accessToken: string,
  paymentId: string,
  tenantId: string,
  reason: string
): Promise<{ payment: SubscriptionPaymentItem }> {
  return apiFetch<{ payment: SubscriptionPaymentItem }>(
    `/api/v1/subscriptions/payments/${paymentId}/reject`,
    {
      method: "POST",
      accessToken,
      authScope: "admin",
      body: JSON.stringify({ tenant_id: tenantId, reason }),
    }
  );
}
