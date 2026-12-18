import { apiFetch } from "./http";
import type { AuthScope } from "./tokens";
import type { AuthTokensResponse, HealthResponse, MeResponse } from "./types";

export function fetchHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/api/v1/health", { cache: "no-store" });
}

export function loginWithPassword(
  tenantDomain: string,
  email: string,
  password: string,
  totpCode?: string,
  authScope: AuthScope = "workspace"
): Promise<AuthTokensResponse> {
  return apiFetch<AuthTokensResponse>("/api/v1/auth/login", {
    method: "POST",
    credentials: "include",
    authScope,
    body: JSON.stringify({
      tenant_domain: tenantDomain,
      email,
      password,
      ...(totpCode ? { totp_code: totpCode } : {}),
    }),
  });
}

export function fetchCurrentUser(accessToken: string, authScope: AuthScope = "workspace"): Promise<MeResponse> {
  return apiFetch<MeResponse>("/api/v1/auth/me", {
    accessToken,
    authScope,
    credentials: "include",
    cache: "no-store",
  });
}

export function refreshAuthTokens(authScope: AuthScope): Promise<AuthTokensResponse> {
  return apiFetch<AuthTokensResponse>("/api/v1/auth/refresh", {
    method: "POST",
    credentials: "include",
    authScope,
  });
}

export function logoutSession(authScope: AuthScope): Promise<{ status: string }> {
  return apiFetch<{ status: string }>("/api/v1/auth/logout", {
    method: "POST",
    credentials: "include",
    authScope,
  });
}

export async function signOutAfterRevocation(
  authScope: AuthScope,
  clearLocalSession: () => void
): Promise<void> {
  await logoutSession(authScope);
  clearLocalSession();
}

export type PasswordResetRequestResponse = {
  message: string;
  /** Development-only: "manual" when the reset email could not be sent. */
  delivery?: "manual";
  /** Development-only: the one-time reset token, present only with delivery: "manual". */
  token?: string;
};

export function requestPasswordReset(
  tenantDomain: string,
  email: string
): Promise<PasswordResetRequestResponse> {
  return apiFetch<PasswordResetRequestResponse>("/api/v1/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ tenant_domain: tenantDomain, email }),
  });
}

export function resetPasswordWithToken(
  token: string,
  newPassword: string
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>("/api/v1/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ token, new_password: newPassword }),
  });
}

export function changePassword(
  accessToken: string,
  currentPassword: string,
  newPassword: string,
  authScope: AuthScope = "workspace"
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>("/api/v1/auth/change-password", {
    method: "POST",
    accessToken,
    authScope,
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
}

export function issueInvitation(accessToken: string, authScope: AuthScope, id: string) {
  return apiFetch<{ delivery: "sent" } | { delivery: "manual"; token: string }>(
    "/api/v1/users/" + encodeURIComponent(id) + "/invite",
    { method: "POST", accessToken, authScope }
  );
}
