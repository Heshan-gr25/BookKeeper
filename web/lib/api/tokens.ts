export type AuthScope = "workspace" | "admin";

export interface StoredTokens {
  accessToken: string | null;
  refreshToken: string | null;
}

const accessTokens: Record<AuthScope, string | null> = {
  workspace: null,
  admin: null,
};

const legacyTokenKeys = [
  "bookkeeper_access_token",
  "bookkeeper_refresh_token",
  "bookkeeper_admin_access_token",
  "bookkeeper_admin_refresh_token",
];
let legacyTokensCleared = false;

function clearLegacyTokenStorage(): void {
  if (typeof window === "undefined" || legacyTokensCleared) return;
  for (const key of legacyTokenKeys) {
    window.localStorage.removeItem(key);
  }
  legacyTokensCleared = true;
}

clearLegacyTokenStorage();

export function getTokensForScope(scope: AuthScope): StoredTokens {
  if (typeof window === "undefined") {
    return { accessToken: null, refreshToken: null };
  }
  clearLegacyTokenStorage();
  return {
    accessToken: accessTokens[scope],
    refreshToken: null,
  };
}

export function getCurrentAccessToken(scope: AuthScope, fallback: string): string {
  return getTokensForScope(scope).accessToken ?? fallback;
}

export function saveTokensForScope(scope: AuthScope, accessToken: string): void {
  if (typeof window === "undefined") return;
  clearLegacyTokenStorage();
  accessTokens[scope] = accessToken;
}

export function clearTokensForScope(scope: AuthScope): void {
  if (typeof window === "undefined") return;
  clearLegacyTokenStorage();
  accessTokens[scope] = null;
}

export function getStoredTokens(): StoredTokens {
  return getTokensForScope("workspace");
}

export function saveStoredTokens(accessToken: string): void {
  saveTokensForScope("workspace", accessToken);
}

export function clearStoredTokens(): void {
  clearTokensForScope("workspace");
}

export function getStoredAdminTokens(): StoredTokens {
  return getTokensForScope("admin");
}

export function saveStoredAdminTokens(accessToken: string): void {
  saveTokensForScope("admin", accessToken);
}

export function clearStoredAdminTokens(): void {
  clearTokensForScope("admin");
}
