import { describe, expect, it } from "vitest";
import { cashFundingSchema } from "../lib/validation/schemas";
import { accountingCashBalance, needsDailyCloseReminder } from "../features/workspace/daily-cash-summary";

const draft = { source: "opening", debit_account_id: "00000000-0000-4000-8000-000000000001", credit_account_id: "00000000-0000-4000-8000-000000000002", amount: "5000.00", entry_date: "2026-01-01", reference: "OPEN-1", description: "Existing business cash" };

describe("cash funding and reconciliation", () => {
  it("accepts both explicit business sources and rejects an unspecified source", () => {
    expect(cashFundingSchema.safeParse(draft).success).toBe(true);
    expect(cashFundingSchema.safeParse({ ...draft, source: "transfer" }).success).toBe(true);
    expect(cashFundingSchema.safeParse({ ...draft, source: "" }).success).toBe(false);
  });
  it("rejects self transfers, zero, excess precision, invalid dates and blank references", () => {
    for (const change of [{ credit_account_id: draft.debit_account_id }, { amount: "0.00" }, { amount: "1.001" }, { entry_date: "2026-02-30" }, { reference: " " }]) {
      expect(cashFundingSchema.safeParse({ ...draft, ...change }).success).toBe(false);
    }
  });
  it("calculates accounting cash from recorded balances and movements without importing a drawer count", () => {
    expect(accountingCashBalance("0", "0", "0")).toBe("0.00");
    expect(accountingCashBalance("5000", "100.02", "20.01")).toBe("5080.01");
    expect(accountingCashBalance("0", "0", "0.01")).toBe("-0.01");
    expect(accountingCashBalance("9999999999999.99", "0.02", "0.01")).toBe("10000000000000.00");
    expect(accountingCashBalance("unknown", "0", "0")).toBeNull();
  });
  it("does not remind about closed or pending-review days", () => {
    expect(needsDailyCloseReminder("closed", "19:00", "18:00")).toBe(false);
    expect(needsDailyCloseReminder("pending_approval", "19:00", "18:00")).toBe(false);
    expect(needsDailyCloseReminder(undefined, "17:59", "18:00")).toBe(false);
    expect(needsDailyCloseReminder("rejected", "18:00", "18:00")).toBe(true);
  });
});
