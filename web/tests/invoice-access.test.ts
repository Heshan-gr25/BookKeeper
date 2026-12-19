import { describe, expect, it } from "vitest";
import { canEnterInvoices, invoiceOverdueDays } from "../features/workspace/invoice-access";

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

describe("invoice overdue days", () => {
  it.each([
    ["sent", "2026-12-10", "2026-12-19", 9],
    ["partial", "2026-11-30", "2026-12-01", 1],
    ["sent", "2026-12-19", "2026-12-19", 0],
    ["sent", "2027-01-18", "2026-12-19", 0],
    ["paid", "2026-12-01", "2026-12-19", 0],
    ["cancelled", "2026-12-01", "2026-12-19", 0],
    ["sent", "", "2026-12-19", 0],
  ])("%s due %s on %s is %d days overdue", (status, due, today, want) => {
    expect(invoiceOverdueDays(status, due, today)).toBe(want);
  });
});
