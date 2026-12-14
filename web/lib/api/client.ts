import { appConfig } from "../config";

// HealthResponse matches GET /api/v1/health from the Go backend.
export interface HealthResponse {
  status: string;
  service: string;
  env: string;
  timestamp: string;
}

export type ApiRole =
  | "product_owner"
  | "firm_admin"
  | "branch_admin"
  | "accountant"
  | "cashier"
  | "salesperson"
  | "viewer";

export interface AuthUser {
  id: string;
  tenant_id: string;
  email: string;
  role: ApiRole;
  status: string;
  permissions?: string[];
}

export interface AuthTenant {
  id: string;
  type: string;
  name: string;
  domain?: string;
  status: string;
  metadata?: Record<string, unknown>;
}

export interface AuthTokensResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: AuthUser;
  tenant: AuthTenant;
}

export interface MeResponse {
  user: AuthUser;
  tenant: AuthTenant;
}

const ACCESS_TOKEN_KEY = "bookkeeper_access_token";
const REFRESH_TOKEN_KEY = "bookkeeper_refresh_token";
const ADMIN_ACCESS_TOKEN_KEY = "bookkeeper_admin_access_token";
const ADMIN_REFRESH_TOKEN_KEY = "bookkeeper_admin_refresh_token";

export function getStoredTokens(): { accessToken: string | null; refreshToken: string | null } {
  if (typeof window === "undefined") {
    return { accessToken: null, refreshToken: null };
  }
  return {
    accessToken: window.localStorage.getItem(ACCESS_TOKEN_KEY),
    refreshToken: window.localStorage.getItem(REFRESH_TOKEN_KEY),
  };
}

export function saveStoredTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

export function clearStoredTokens(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
}

export function getStoredAdminTokens(): { accessToken: string | null; refreshToken: string | null } {
  if (typeof window === "undefined") {
    return { accessToken: null, refreshToken: null };
  }
  return {
    accessToken: window.localStorage.getItem(ADMIN_ACCESS_TOKEN_KEY),
    refreshToken: window.localStorage.getItem(ADMIN_REFRESH_TOKEN_KEY),
  };
}

export function saveStoredAdminTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ADMIN_ACCESS_TOKEN_KEY, accessToken);
  window.localStorage.setItem(ADMIN_REFRESH_TOKEN_KEY, refreshToken);
}

export function clearStoredAdminTokens(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ADMIN_ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(ADMIN_REFRESH_TOKEN_KEY);
}

// apiFetch is the shared typed HTTP wrapper pointing to NEXT_PUBLIC_API_URL.
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${appConfig.apiUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!res.ok) {
    let message = `API ${res.status}: ${res.statusText}`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // Keep default status message when response body is not JSON.
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

// fetchHealth checks backend liveness without caching.
export function fetchHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/api/v1/health", { cache: "no-store" });
}

export function loginWithPassword(
  tenantDomain: string,
  email: string,
  password: string
): Promise<AuthTokensResponse> {
  return apiFetch<AuthTokensResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ tenant_domain: tenantDomain, email, password }),
  });
}

export function adminListFirms(accessToken: string): Promise<{ firms: AuthTenant[] }> {
  return apiFetch<{ firms: AuthTenant[] }>("/api/v1/admin/firms", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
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
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ company_name: companyName, domain, email, password }),
  });
}

export function adminListUsers(accessToken: string): Promise<{ users: AuthUser[] }> {
  return apiFetch<{ users: AuthUser[] }>("/api/v1/admin/users", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
}

export function adminUpdateTenantStatus(
  accessToken: string,
  tenantId: string,
  status: "active" | "inactive" | "suspended"
): Promise<AuthTenant> {
  return apiFetch<AuthTenant>(`/api/v1/tenants/${tenantId}/status`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ status }),
  });
}

export function fetchCurrentUser(accessToken: string): Promise<MeResponse> {
  return apiFetch<MeResponse>("/api/v1/auth/me", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
}

export function refreshAuthTokens(refreshToken: string): Promise<AuthTokensResponse> {
  return apiFetch<AuthTokensResponse>("/api/v1/auth/refresh", {
    method: "POST",
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
}

export function logoutSession(refreshToken: string): Promise<{ status: string }> {
  return apiFetch<{ status: string }>("/api/v1/auth/logout", {
    method: "POST",
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
}

export function requestPasswordReset(
  tenantDomain: string,
  email: string
): Promise<{ message: string; dev_reset_token?: string }> {
  return apiFetch<{ message: string; dev_reset_token?: string }>("/api/v1/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ tenant_domain: tenantDomain, email }),
  });
}
