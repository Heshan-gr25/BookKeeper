import { apiFetch } from "./http";

export type NotificationItem = {
  id: string;
  tenant_id: string;
  user_id: string;
  category: string;
  severity: "info" | "success" | "warning" | "critical" | string;
  title: string;
  body: string;
  link_url: string;
  is_read: boolean;
  created_at: string;
};

export type NotificationsResponse = {
  notifications: NotificationItem[];
  unread_count: number;
};

export function listNotifications(
  accessToken: string,
  authScope: "workspace" | "admin" = "workspace",
  limit = 25,
): Promise<NotificationsResponse> {
  return apiFetch<NotificationsResponse>(`/api/v1/notifications?limit=${limit}`, {
    accessToken,
    authScope,
    cache: "no-store",
  });
}

export function markNotificationRead(
  accessToken: string,
  id: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
    method: "PATCH",
    accessToken,
    authScope,
  });
}

export function markAllNotificationsRead(
  accessToken: string,
  authScope: "workspace" | "admin" = "workspace",
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>("/api/v1/notifications/read-all", {
    method: "POST",
    accessToken,
    authScope,
  });
}
