import { appConfig } from "../config";
import {
  type AuthScope,
  clearTokensForScope,
  getTokensForScope,
  saveTokensForScope,
} from "./tokens";
import type { AuthTokensResponse, PageQuery } from "./types";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function parseErrorMessage(res: Response): Promise<string> {
  let message = `API ${res.status}: ${res.statusText}`;
  try {
    const errBody = (await res.json()) as { error?: string };
    if (errBody?.error) message = errBody.error;
  } catch {
    // Keep default status message when response body is not JSON.
  }
  return message;
}

// Single-flight refresh promises per auth scope prevent concurrent 401 stampedes.
const inflightRefresh: Partial<Record<AuthScope, Promise<string | null>>> = {};

async function refreshScopeToken(scope: AuthScope): Promise<string | null> {
  if (inflightRefresh[scope]) {
    return inflightRefresh[scope]!;
  }

  const promise = (async () => {
    const { refreshToken } = getTokensForScope(scope);
    if (!refreshToken) return null;

    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        clearTokensForScope(scope);
        return null;
      }
      const tokens = (await res.json()) as AuthTokensResponse;
      saveTokensForScope(scope, tokens.access_token, tokens.refresh_token);
      return tokens.access_token;
    } catch {
      return null;
    } finally {
      delete inflightRefresh[scope];
    }
  })();

  inflightRefresh[scope] = promise;
  return promise;
}

export interface ApiFetchOptions extends RequestInit {
  /** Optional auth scope enabling automatic single-flight 401 refresh-and-retry. */
  authScope?: AuthScope;
  /** Explicit access token override; falls back to stored token when authScope is set. */
  accessToken?: string;
}

// apiFetch is the shared typed HTTP wrapper pointing to NEXT_PUBLIC_API_URL.
export async function apiFetch<T>(path: string, init?: ApiFetchOptions): Promise<T> {
  const { authScope, accessToken, ...fetchInit } = init ?? {};
  const resolvedToken = accessToken ?? (authScope ? getTokensForScope(authScope).accessToken : null);

  const buildHeaders = (token: string | null): HeadersInit => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (fetchInit.headers) {
      const incoming = new Headers(fetchInit.headers);
      incoming.forEach((value, key) => {
        headers[key] = value;
      });
    }
    if (token && !headers.Authorization && !headers.authorization) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  let res = await fetch(`${appConfig.apiUrl}${path}`, {
    ...fetchInit,
    headers: buildHeaders(resolvedToken),
  });

  // Automatically refresh and retry once on 401 when authScope is configured.
  if (res.status === 401 && authScope) {
    const nextToken = await refreshScopeToken(authScope);
    if (nextToken) {
      res = await fetch(`${appConfig.apiUrl}${path}`, {
        ...fetchInit,
        headers: buildHeaders(nextToken),
      });
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }

  return res.json() as Promise<T>;
}

export function buildPageQuery(params?: PageQuery): string {
  if (!params) return "";
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.status?.trim()) qs.set("status", params.status.trim());
  const str = qs.toString();
  return str ? `?${str}` : "";
}
