export type AuthScope = "workspace" | "admin";

export interface StoredTokens {
  accessToken: string | null;
  refreshToken: string | null;
}

const TOKEN_KEYS: Record<AuthScope, { access: string; refresh: string }> = {
  workspace: {
    access: "bookkeeper_access_token",
    refresh: "bookkeeper_refresh_token",
  },
  admin: {
    access: "bookkeeper_admin_access_token",
    refresh: "bookkeeper_admin_refresh_token",
  },
};

export function getTokensForScope(scope: AuthScope): StoredTokens {
  if (typeof window === "undefined") {
    return { accessToken: null, refreshToken: null };
  }
  const keys = TOKEN_KEYS[scope];
  return {
    accessToken: window.localStorage.getItem(keys.access),
    refreshToken: window.localStorage.getItem(keys.refresh),
  };
}

export function saveTokensForScope(scope: AuthScope, accessToken: string, refreshToken: string): void {
  if (typeof window === "undefined") return;
  const keys = TOKEN_KEYS[scope];
  window.localStorage.setItem(keys.access, accessToken);
  window.localStorage.setItem(keys.refresh, refreshToken);
}

export function clearTokensForScope(scope: AuthScope): void {
  if (typeof window === "undefined") return;
  const keys = TOKEN_KEYS[scope];
  window.localStorage.removeItem(keys.access);
  window.localStorage.removeItem(keys.refresh);
}

export function getStoredTokens(): StoredTokens {
  return getTokensForScope("workspace");
}

export function saveStoredTokens(accessToken: string, refreshToken: string): void {
  saveTokensForScope("workspace", accessToken, refreshToken);
}

export function clearStoredTokens(): void {
  clearTokensForScope("workspace");
}

export function getStoredAdminTokens(): StoredTokens {
  return getTokensForScope("admin");
}

export function saveStoredAdminTokens(accessToken: string, refreshToken: string): void {
  saveTokensForScope("admin", accessToken, refreshToken);
}

export function clearStoredAdminTokens(): void {
  clearTokensForScope("admin");
}
