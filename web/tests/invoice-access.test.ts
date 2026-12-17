import { describe, expect, it } from "vitest";
import { canEnterInvoices } from "../features/workspace/invoice-access";

describe("invoice entry permissions", () => {
  it.each(["cashbook:write", "invoices:payment", "sales:write", "journal:write"])("allows invoice entry with %s", (permission) => {
    expect(canEnterInvoices([permission])).toBe(true);
  });
  it("does not grant invoice entry to readers or revoked permissions", () => {
    expect(canEnterInvoices(["reports:view"])).toBe(false);
    expect(canEnterInvoices([])).toBe(false);
    expect(canEnterInvoices(undefined)).toBe(false);
  });
});
