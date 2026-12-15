import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changePassword } from "../lib/api/auth";
import { apiFetch, buildPageQuery } from "../lib/api/http";
import {
  clearStoredAdminTokens,
  clearStoredTokens,
  getStoredAdminTokens,
  getStoredTokens,
  saveStoredAdminTokens,
  saveStoredTokens,
} from "../lib/api/tokens";

const storage = new Map<string, string>();
const localStorage = {
  getItem: vi.fn((key: string) => storage.get(key) ?? null),
  setItem: vi.fn((key: string, value: string) => storage.set(key, value)),
  removeItem: vi.fn((key: string) => storage.delete(key)),
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window", { localStorage });
  clearStoredTokens();
  clearStoredAdminTokens();
  localStorage.getItem.mockClear();
  localStorage.setItem.mockClear();
  localStorage.removeItem.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("buildPageQuery", () => {
  it("returns empty string when params are omitted", () => {
    expect(buildPageQuery()).toBe("");
    expect(buildPageQuery({})).toBe("");
  });

  it("serializes pagination, search, and status query params", () => {
    const qs = buildPageQuery({
      limit: 25,
      offset: 50,
      search: "  invoice  ",
      status: "posted",
    });
    expect(qs).toBe("?limit=25&offset=50&search=invoice&status=posted");
  });
});

describe("scoped in-memory authentication", () => {
  it("keeps workspace and admin access tokens separate without browser storage", () => {
    saveStoredTokens("workspace-access-token");
    saveStoredAdminTokens("admin-access-token");

    expect(getStoredTokens()).toEqual({
      accessToken: "workspace-access-token",
      refreshToken: null,
    });
    expect(getStoredAdminTokens()).toEqual({
      accessToken: "admin-access-token",
      refreshToken: null,
    });
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it("refreshes with the scope cookie and retries the request only once", async () => {
    saveStoredTokens("expired-workspace-token");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "expired" }, 401))
      .mockResolvedValueOnce(jsonResponse({ access_token: "rotated-workspace-token" }))
      .mockResolvedValueOnce(jsonResponse({ result: "ok" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch<{ result: string }>("/api/v1/profile")).resolves.toEqual({ result: "ok" });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const refreshRequest = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(refreshRequest.credentials).toBe("include");
    expect(refreshRequest.body).toBeUndefined();
    expect(new Headers(refreshRequest.headers).get("X-Auth-Scope")).toBe("workspace");
    expect(getStoredTokens().accessToken).toBe("rotated-workspace-token");
  });

  it("clears only the scope whose refresh cookie is rejected", async () => {
    saveStoredTokens("valid-workspace-token");
    saveStoredAdminTokens("expired-admin-token");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "expired" }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: "invalid refresh cookie" }, 401));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch("/api/v1/admin/firms", { authScope: "admin" })).rejects.toThrow("expired");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getStoredAdminTokens().accessToken).toBeNull();
    expect(getStoredTokens().accessToken).toBe("valid-workspace-token");
  });

  it("uses the selected scope when changing a password", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);

    await changePassword("admin-access-token", "current-password", "new-password", "admin");

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(request.headers).get("X-Auth-Scope")).toBe("admin");
  });
});
