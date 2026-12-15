import { appConfig } from "../config";
import type { PageQuery } from "./types";
import {
  clearStoredAdminTokens,
  clearStoredTokens,
  getStoredAdminTokens,
  getStoredTokens,
  saveStoredAdminTokens,
  saveStoredTokens,
} from "./tokens";

import type { AuthScope } from "./tokens";

export interface ApiFetchInit extends Omit<RequestInit, "headers"> {
  accessToken?: string | null;
  authScope?: AuthScope;
  headers?: Record<string, string>;
}

interface TokenPair {
  accessToken: string | null;
  refreshToken: string | null;
}

const refreshInFlight: Partial<Record<AuthScope, Promise<string | null>>> = {};

function readTokens(scope: AuthScope): TokenPair {
  return scope === "admin" ? getStoredAdminTokens() : getStoredTokens();
}

function writeTokens(scope: AuthScope, accessToken: string, refreshToken: string): void {
  if (scope === "admin") {
    saveStoredAdminTokens(accessToken, refreshToken);
    return;
  }
  saveStoredTokens(accessToken, refreshToken);
}

function clearTokens(scope: AuthScope): void {
  if (scope === "admin") {
    clearStoredAdminTokens();
    return;
  }
  clearStoredTokens();
}

// refreshAccessToken rotates the stored refresh token once per scope, even when
// several requests receive a 401 at the same time.
async function refreshAccessToken(scope: AuthScope): Promise<string | null> {
  const existing = refreshInFlight[scope];
  if (existing) return existing;

  const { refreshToken } = readTokens(scope);
  if (!refreshToken) return null;

  const pending = (async () => {
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: "no-store",
      });
      if (!res.ok) {
        clearTokens(scope);
        return null;
      }
      const data = (await res.json()) as {
        access_token: string;
        refresh_token: string;
      };
      writeTokens(scope, data.access_token, data.refresh_token);
      return data.access_token;
    } catch {
      return null;
    } finally {
      delete refreshInFlight[scope];
    }
  })();

  refreshInFlight[scope] = pending;
  return pending;
}

async function readErrorMessage(res: Response): Promise<string> {
  let message = `API ${res.status}: ${res.statusText}`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body?.error) message = body.error;
  } catch {
    // Keep the status message when the body is not JSON.
  }
  return message;
}

export async function apiFetch<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
  const {
    accessToken: explicitAccessToken,
    authScope = "workspace",
    headers,
    ...requestInit
  } = init;

  let accessToken = explicitAccessToken ?? readTokens(authScope).accessToken;

  const send = (token: string | null | undefined) =>
    fetch(`${appConfig.apiUrl}${path}`, {
      ...requestInit,
      headers: {
        ...(requestInit.body instanceof FormData
          ? {}
          : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });

  let res = await send(accessToken);

  if (res.status === 401 && accessToken) {
    const refreshed = await refreshAccessToken(authScope);
    if (refreshed) {
      accessToken = refreshed;
      res = await send(refreshed);
    }
  }

  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export function buildPageQuery(params?: PageQuery): string {
  if (!params) return "";
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.status?.trim()) qs.set("status", params.status.trim());
  const query = qs.toString();
  return query ? `?${query}` : "";
}
