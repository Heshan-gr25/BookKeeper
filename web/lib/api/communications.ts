import { apiFetch } from "./http";

export type AssignableTenantOption = {
  id: string;
  name: string;
  type: "firm" | "business" | "branch" | string;
};

export type AssignableUserOption = {
  id: string;
  email: string;
  role: string;
  tenant_id: string;
  tenant_name: string;
};

export type BroadcastItem = {
  id: string;
  sender_tenant_id: string;
  sender_email: string;
  sender_role: string;
  target_mode: "scope_all" | "tenants" | "users" | string;
  target_summary: string;
  category: string;
  severity: "info" | "success" | "warning" | "critical" | string;
  title: string;
  body: string;
  link_url: string;
  send_email: boolean;
  pin_banner: boolean;
  require_ack: boolean;
  expires_at?: string | null;
  recipient_count: number;
  email_sent_count: number;
  email_failed_count: number;
  read_count: number;
  ack_count: number;
  created_at: string;
};

export type BroadcastReceiptItem = {
  user_id: string;
  email: string;
  role: string;
  tenant_name: string;
  read_at?: string | null;
  acknowledged_at?: string | null;
  email_status: "skipped" | "sent" | "failed" | string;
};

export type PinnedAnnouncementItem = {
  id: string;
  sender_email: string;
  sender_role: string;
  category: string;
  severity: "info" | "success" | "warning" | "critical" | string;
  title: string;
  body: string;
  link_url: string;
  require_ack: boolean;
  expires_at?: string | null;
  created_at: string;
};

export function listBroadcastTargets(
  accessToken: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ tenants: AssignableTenantOption[]; users: AssignableUserOption[] }> {
  return apiFetch("/api/v1/communications/targets", {
    accessToken,
    authScope,
    cache: "no-store",
  });
}

export function previewBroadcast(
  accessToken: string,
  payload: {
    target_mode: "scope_all" | "tenants" | "users";
    target_tenant_ids: string[];
    target_roles: string[];
    target_user_ids: string[];
  },
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ recipient_count: number; tenant_count: number }> {
  return apiFetch("/api/v1/communications/preview", {
    method: "POST",
    accessToken,
    authScope,
    body: JSON.stringify(payload),
  });
}

export function sendBroadcast(
  accessToken: string,
  payload: {
    target_mode: "scope_all" | "tenants" | "users";
    target_tenant_ids: string[];
    target_roles: string[];
    target_user_ids: string[];
    category: string;
    severity: string;
    title: string;
    body: string;
    link_url: string;
    send_email: boolean;
    pin_banner: boolean;
    require_ack: boolean;
    expires_in_hours: number;
  },
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ id: string; recipient_count: number }> {
  return apiFetch("/api/v1/communications/broadcasts", {
    method: "POST",
    accessToken,
    authScope,
    body: JSON.stringify(payload),
  });
}

export function listBroadcasts(
  accessToken: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ broadcasts: BroadcastItem[] }> {
  return apiFetch("/api/v1/communications/broadcasts", {
    accessToken,
    authScope,
    cache: "no-store",
  });
}

export function listBroadcastReceipts(
  accessToken: string,
  id: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ receipts: BroadcastReceiptItem[] }> {
  return apiFetch(`/api/v1/communications/broadcasts/${encodeURIComponent(id)}/receipts`, {
    accessToken,
    authScope,
    cache: "no-store",
  });
}

export function unpinBroadcast(
  accessToken: string,
  id: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ status: string }> {
  return apiFetch(`/api/v1/communications/broadcasts/${encodeURIComponent(id)}/unpin`, {
    method: "PATCH",
    accessToken,
    authScope,
  });
}

export function retryBroadcastEmails(
  accessToken: string,
  id: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ queued: number }> {
  return apiFetch(`/api/v1/communications/broadcasts/${encodeURIComponent(id)}/retry-emails`, {
    method: "POST",
    accessToken,
    authScope,
  });
}

export function listPinnedAnnouncements(
  accessToken: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ pinned: PinnedAnnouncementItem[] }> {
  return apiFetch("/api/v1/communications/pinned", {
    accessToken,
    authScope,
    cache: "no-store",
  });
}

export function acknowledgeBroadcast(
  accessToken: string,
  id: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ status: string }> {
  return apiFetch(`/api/v1/communications/broadcasts/${encodeURIComponent(id)}/ack`, {
    method: "POST",
    accessToken,
    authScope,
  });
}
