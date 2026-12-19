import { describe, expect, it } from "vitest";
import { allStatementPages } from "../features/workspace/statement-pages";
describe("complete statements", () => {
  it("includes later pages before returning balances", async () => {
    const offsets: number[] = [];
    const result = await allStatementPages(async ({ offset = 0 }) => {
      offsets.push(offset);
      return { invoices: [offset], pagination: { limit: 1, offset, total: 3, has_more: offset < 2 } };
    }, "invoices");
    expect(offsets).toEqual([0, 1, 2]);
    expect(result.invoices).toEqual([0, 1, 2]);
  });
  it("rejects incomplete data instead of showing a partial balance", async () => {
    await expect(allStatementPages(async () => ({ invoices: [], pagination: { limit: 200, offset: 0, total: 20, has_more: true } }), "invoices")).rejects.toThrow("Incomplete");
  });
  it("propagates failed later pages", async () => {
    await expect(allStatementPages(async ({ offset }) => {
      if (offset) throw new Error("unavailable");
      return { invoices: [1], pagination: { limit: 1, offset: 0, total: 2, has_more: true } };
    }, "invoices")).rejects.toThrow("unavailable");
  });
});
