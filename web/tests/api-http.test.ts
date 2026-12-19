import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { issueInvitation, changePassword, signOutAfterRevocation } from "../lib/api/auth";
import { apiFetch, buildPageQuery } from "../lib/api/http";
import { adminExportAuditLogsCsv } from "../lib/api/admin";
import * as workspaceApi from "../lib/api/workspace";
import {
  clearStoredAdminTokens,
  clearStoredTokens,
  getStoredAdminTokens,
  getStoredTokens,
  getCurrentAccessToken,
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
  it("prefers the refreshed token over a stale poller token", () => {
    saveStoredAdminTokens("rotated-admin-token");

    expect(getCurrentAccessToken("admin", "stale-admin-token")).toBe(
      "rotated-admin-token"
    );
  });

  it("uses the supplied token when the selected scope has no stored token", () => {
    expect(getCurrentAccessToken("workspace", "workspace-shell-token")).toBe(
      "workspace-shell-token"
    );
  });

  it("does not use a token from the other authentication scope", () => {
    saveStoredTokens("workspace-access-token");

    expect(getCurrentAccessToken("admin", "admin-shell-token")).toBe(
      "admin-shell-token"
    );
  });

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

  it("keeps local credentials when server logout revocation fails", async () => {
    saveStoredTokens("workspace-access-token");
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ error: "failed to logout" }, 500)
    );
    vi.stubGlobal("fetch", fetchMock);
    const clearLocalSession = vi.fn(clearStoredTokens);

    await expect(
      signOutAfterRevocation("workspace", clearLocalSession)
    ).rejects.toThrow("failed to logout");

    expect(clearLocalSession).not.toHaveBeenCalled();
    expect(getStoredTokens().accessToken).toBe("workspace-access-token");
  });

  it("clears local credentials after server logout revocation succeeds", async () => {
    saveStoredTokens("workspace-access-token");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ status: "logged_out" })));
    const clearLocalSession = vi.fn(clearStoredTokens);

    await signOutAfterRevocation("workspace", clearLocalSession);

    expect(clearLocalSession).toHaveBeenCalledOnce();
    expect(getStoredTokens().accessToken).toBeNull();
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

  it.each([401, 402, 403])("preserves status and details for HTTP %i", async (status) => {
    const body = { error: `request rejected ${status}`, code: `E${status}` };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(body, status));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch("/api/v1/test")).rejects.toMatchObject({
      status,
      details: body,
      message: body.error,
    });

    expect(fetchMock).toHaveBeenCalledOnce();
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

describe("workspace workflow mutations", () => {
  const token = "workspace-access-token";
  const journalId = "journal-123";
  const approvalId = "approval-456";
  const payload = {
    entity_type: "journal_entry",
    entity_id: journalId,
    summary: "Monthly adjustment",
    amount_lkr: "1250.00",
  };

  const actions: Array<{
    name: string;
    args: unknown[];
    path: string;
    body?: unknown;
  }> = [
    { name: "submitWorkspaceApproval", args: [token, payload], path: "/api/v1/approvals", body: payload },
    { name: "approveWorkspaceApproval", args: [token, approvalId], path: `/api/v1/approvals/${approvalId}/approve` },
    {
      name: "rejectWorkspaceApproval",
      args: [token, approvalId, "Correct the date"],
      path: `/api/v1/approvals/${approvalId}/reject`,
      body: { reason: "Correct the date" },
    },
    { name: "postWorkspaceApproval", args: [token, approvalId], path: `/api/v1/approvals/${approvalId}/post` },
    { name: "cancelWorkspaceApproval", args: [token, approvalId], path: `/api/v1/approvals/${approvalId}/cancel` },
    { name: "resubmitWorkspaceApproval", args: [token, approvalId], path: `/api/v1/approvals/${approvalId}/resubmit` },
    { name: "submitWorkspaceJournal", args: [token, journalId], path: `/api/v1/journals/${journalId}/submit` },
    { name: "approveWorkspaceJournal", args: [token, journalId], path: `/api/v1/journals/${journalId}/approve` },
    { name: "postWorkspaceJournal", args: [token, journalId], path: `/api/v1/journals/${journalId}/post` },
    { name: "cancelWorkspaceJournal", args: [token, journalId], path: `/api/v1/journals/${journalId}/cancel` },
  ];

  it.each(actions)("sends $name to its scoped route", async ({ name, args, path, body }) => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ status: "ok" }));
    vi.stubGlobal("fetch", fetchMock);
    const action = Reflect.get(workspaceApi, name);
    expect(action).toBeTypeOf("function");

    await (action as (...values: unknown[]) => Promise<unknown>)(...args);

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(requestUrl).toContain(path);
    expect(requestInit.method).toBe("POST");
    expect(new Headers(requestInit.headers).get("X-Auth-Scope")).toBe("workspace");
    expect(new Headers(requestInit.headers).get("Authorization")).toBe(`Bearer ${token}`);
    expect(requestInit.body).toBe(body === undefined ? undefined : JSON.stringify(body));
  });

  it("propagates journal transition errors to the caller", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: "entry is no longer pending" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    const action = Reflect.get(workspaceApi, "approveWorkspaceJournal");
    expect(action).toBeTypeOf("function");

    await expect(
      (action as (...values: unknown[]) => Promise<unknown>)(token, journalId)
    ).rejects.toThrow("entry is no longer pending");
  });

  it("requests workspace audit logs with workspace authentication scope", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ audit_logs: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const action = Reflect.get(workspaceApi, "listWorkspaceAuditLogs");
    expect(action).toBeTypeOf("function");
    if (typeof action !== "function") return;

    await action(token, { limit: 25 });

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(requestUrl).toContain("/api/v1/audit-logs?limit=25");
    expect(new Headers(requestInit.headers).get("X-Auth-Scope")).toBe("workspace");
  });

  it("exports all matching admin events without the current page bounds", async () => {
    const request = vi.fn().mockResolvedValue(new Response("audit log", { status: 200 }));
    vi.stubGlobal("fetch", request);
    const filters = {
      mine: true, status: "failed", event_type: "auth.login",
      from: "2026-12-01T00:00:00Z", until: "2026-12-15T00:00:00Z",
    };
    await adminExportAuditLogsCsv("admin-token", { ...filters, offset: 120, limit: 20 });
    const url = new URL(request.mock.calls[0][0], "http://localhost");
    expect(url.pathname).toBe("/api/v1/admin/audit-logs");
    expect(Object.fromEntries(url.searchParams)).toEqual({ ...filters, mine: "true", format: "csv" });
  });

  it("requests audit CSV exports with admin authentication scope", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("audit log", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(adminExportAuditLogsCsv("admin-token")).resolves.toBeInstanceOf(Blob);

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(requestUrl).toContain("/api/v1/admin/audit-logs?format=csv");
    expect(new Headers(requestInit.headers).get("X-Auth-Scope")).toBe("admin");
  });
});

it.each(["admin", "workspace"] as const)("issues invitations with the %s session", async scope => {
  const request = vi.fn().mockResolvedValue(jsonResponse({ delivery: "manual", token: "example" }));
  vi.stubGlobal("fetch", request);
  const result = await issueInvitation("access", scope, "fixture");
  expect(result.delivery).toBe("manual");
  const [url, init] = request.mock.calls[0];
  expect(String(url)).toMatch(/users\/fixture\/invite$/);
  expect(init.method).toBe("POST");
  expect(new Headers(init.headers).get("X-Auth-Scope")).toBe(scope);
  expect(localStorage.setItem).not.toHaveBeenCalled();
});
