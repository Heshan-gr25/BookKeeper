import { describe, expect, it } from "vitest";
import { dashboardLedgerPeriods } from "../features/workspace/dashboard-ledger";
import { colomboBusinessDate } from "../lib/cash-opening";
import { transactionDefaultAccounts } from "../features/workspace/transaction-defaults";

describe("posted dashboard periods and monetary account defaults", () => {
  it("uses the Colombo date before UTC midnight", () => {
    expect(colomboBusinessDate(new Date("2026-12-17T19:20:00Z"))).toBe("2026-12-18");
  });
  it("covers every day of the month once without including future activity", () => {
    expect(dashboardLedgerPeriods("This month", "2026-12-18")).toEqual([
      { from: "2026-12-01", to: "2026-12-07", label: "Week 1" },
      { from: "2026-12-08", to: "2026-12-14", label: "Week 2" },
      { from: "2026-12-15", to: "2026-12-18", label: "Week 3" },
    ]);
    expect(dashboardLedgerPeriods("This month", "2026-12-31").at(-1)?.to).toBe("2026-12-31");
  });
  it("uses calendar year and handles rolling months across a year boundary", () => {
    const year = dashboardLedgerPeriods("This year", "2026-03-03");
    expect(year[0].from).toBe("2026-01-01");
    expect(year.at(-1)?.to).toBe("2026-03-03");
    const rolling = dashboardLedgerPeriods("Last 6 months", "2026-02-01");
    expect(rolling).toHaveLength(6);
    expect(rolling[0].from).toBe("2025-09-01");
  });
  it("builds daily buckets for Last 7 days and Last 14 days", () => {
    const seven = dashboardLedgerPeriods("Last 7 days", "2026-12-19");
    expect(seven).toHaveLength(7);
    expect(seven[0]).toEqual({ from: "2026-12-13", to: "2026-12-13", label: "13 Dec" });
    expect(seven[6]).toEqual({ from: "2026-12-19", to: "2026-12-19", label: "19 Dec" });
    const fourteen = dashboardLedgerPeriods("Last 14 days", "2026-12-19");
    expect(fourteen).toHaveLength(14);
    expect(fourteen[0].from).toBe("2026-12-06");
    expect(fourteen[13].to).toBe("2026-12-19");
  });
  it("does not treat cash at bank as cash in the drawer", () => {
    const accounts = [{ id: "bank", name: "Cash at bank", type: "asset" }, { id: "cash", name: "Cash drawer", type: "asset" }, { id: "petty", name: "Petty cash", type: "asset" }, { id: "sales", name: "Sales", type: "income" }];
    expect(transactionDefaultAccounts("cash", "in", accounts)).toEqual({ debit_account_id: "cash", credit_account_id: "sales" });
    expect(transactionDefaultAccounts("petty_cash", "in", accounts)).toEqual({ debit_account_id: "petty", credit_account_id: "cash" });
  });
});
