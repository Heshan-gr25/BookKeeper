import { afterEach, describe, expect, it, vi } from "vitest";
import { getWorkspaceLogo, uploadWorkspaceLogo } from "../lib/api/workspace";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("workspace logo API", () => {
  it("uploads a logo as multipart data with workspace authentication", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["logo-bytes"], "company.png", { type: "image/png" });

    await uploadWorkspaceLogo("workspace-token", file);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/api/v1/workspace/settings/logo");
    expect(init.method).toBe("PUT");
    expect(new Headers(init.headers).get("X-Auth-Scope")).toBe("workspace");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer workspace-token");
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("file")).toBe(file);
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
  });

  it("reads the protected logo endpoint as a no-store blob", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("png-bytes", {
        status: 200,
        headers: { "Content-Type": "image/png" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const logo = await getWorkspaceLogo("workspace-token");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/api/v1/workspace/settings/logo");
    expect(init.cache).toBe("no-store");
    expect(new Headers(init.headers).get("X-Auth-Scope")).toBe("workspace");
    expect(logo).toBeInstanceOf(Blob);
    expect(await logo.text()).toBe("png-bytes");
  });

  it("propagates upload validation errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "logo upload exceeds the 2 MiB limit" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      uploadWorkspaceLogo("workspace-token", new File(["bad"], "logo.svg")),
    ).rejects.toThrow("logo upload exceeds the 2 MiB limit");
  });
});
