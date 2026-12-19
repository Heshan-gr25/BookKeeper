import { afterEach, describe, expect, it, vi } from "vitest";
import { getWorkspaceVoucher, getWorkspaceInvoicePDF } from "../lib/api/workspace";
afterEach(() => vi.unstubAllGlobals());
describe("transaction PDF API", () => {
 it.each([ ["voucher", getWorkspaceVoucher, "/journals/id%2Funsafe/voucher.pdf"], ["invoice", getWorkspaceInvoicePDF, "/invoices/id%2Funsafe/pdf"] ] as const)("loads %s with workspace authentication", async (_kind, fetchPDF, path) => {
  const fetch=vi.fn().mockResolvedValue(new Response("%PDF-test",{headers:{"Content-Type":"application/pdf"}}));vi.stubGlobal("fetch",fetch);
  const blob=await fetchPDF("access-token","id/unsafe");
  expect(await blob.text()).toBe("%PDF-test");
  const [url,init]=fetch.mock.calls[0];expect(url).toContain(path);
  expect(init.headers.Authorization).toBe("Bearer access-token");expect(init.headers["X-Auth-Scope"]).toBe("workspace");expect(init.cache).toBe("no-store");
 });
 it("surfaces denied access", async () => {
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify({error:"forbidden"}),{status:403})));
  await expect(getWorkspaceVoucher("token","id")).rejects.toThrow("forbidden");
 });
});
