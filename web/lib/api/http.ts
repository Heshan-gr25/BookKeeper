import { appConfig } from "../config";
import type { ApiErrorDetails, PageQuery } from "./types";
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

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly details: ApiErrorDetails | undefined,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const refreshInFlight: Partial<Record<AuthScope, Promise<string | null>>> = {};

function readTokens(scope: AuthScope) {
  return scope === "admin" ? getStoredAdminTokens() : getStoredTokens();
}

function writeTokens(scope: AuthScope, accessToken: string): void {
  if (scope === "admin") {
    saveStoredAdminTokens(accessToken);
    return;
  }
  saveStoredTokens(accessToken);
}

function clearTokens(scope: AuthScope): void {
  if (scope === "admin") {
    clearStoredAdminTokens();
    return;
  }
  clearStoredTokens();
}

// refreshAccessToken rotates the HttpOnly refresh cookie once per scope, even when
// several requests receive a 401 at the same time.
async function refreshAccessToken(scope: AuthScope): Promise<string | null> {
  const existing = refreshInFlight[scope];
  if (existing) return existing;

  const pending = (async () => {
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "X-Auth-Scope": scope },
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        clearTokens(scope);
        return null;
      }
      const data = (await res.json()) as {
        access_token: string;
      };
      if (typeof data.access_token !== "string" || data.access_token === "") {
        clearTokens(scope);
        return null;
      }
      writeTokens(scope, data.access_token);
      return data.access_token;
    } catch {
      clearTokens(scope);
      return null;
    } finally {
      delete refreshInFlight[scope];
    }
  })();

  refreshInFlight[scope] = pending;
  return pending;
}

function isApiErrorDetails(value: unknown): value is ApiErrorDetails {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readApiError(res: Response): Promise<ApiError> {
  let details: ApiErrorDetails | undefined;
  try {
    const body: unknown = await res.json();
    if (isApiErrorDetails(body)) details = body;
  } catch {
    // Keep the HTTP status when the body is not JSON.
  }
  const message =
    (typeof details?.error === "string" && details.error) ||
    (typeof details?.message === "string" && details.message) ||
    `API ${res.status}: ${res.statusText}`;
  if (
    res.status === 401 &&
    typeof window !== "undefined" &&
    message.toLowerCase().includes("another device")
  ) {
    window.dispatchEvent(new CustomEvent("bookkeeper:session-replaced", { detail: { message } }));
  }
  return new ApiError(res.status, details, message);
}

async function apiRequest(path: string, init: ApiFetchInit): Promise<Response> {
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
        "X-Auth-Scope": authScope,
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
    throw await readApiError(res);
  }

  return res;
}

export async function apiFetch<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
  const res = await apiRequest(path, init);
  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export async function apiFetchBlob(path: string, init: ApiFetchInit = {}): Promise<Blob> {
  const res = await apiRequest(path, init);
  if (res.status === 204) return new Blob();
  return res.blob();
}

export function buildPageQuery(params?: PageQuery): string {
  if (!params) return "";
  const qs = new URLSearchParams();
  if(params.from_date) qs.set("from_date",params.from_date);
  if(params.to_date) qs.set("to_date",params.to_date);
  if(params.view) qs.set("view",params.view);
  if(params.collectible) qs.set("collectible","true");
  if(params.purpose) qs.set("purpose",params.purpose);
  if(params.invoice_id) qs.set("invoice_id",params.invoice_id);
  if(params.customer_id) qs.set("customer_id",params.customer_id);
  if(params.supplier_id) qs.set("supplier_id",params.supplier_id);
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.status?.trim()) qs.set("status", params.status.trim());
  const query = qs.toString();
  return query ? `?${query}` : "";
}
