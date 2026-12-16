import { describe, expect, it } from "vitest";
import {
  buildCashFlowChartData,
  getCashFlowExpenseRecords,
} from "../features/workspace/dashboard-config";

describe("buildCashFlowChartData", () => {
  const today = new Date(2026, 11, 15);

  it("groups dated income and expense records into the selected six-month range", () => {
    const data = buildCashFlowChartData(
      "Last 6 months",
      [
        { date: "2026-07-12", amount: "LKR 1,000.00" },
        { date: "2026-06-30", amount: "LKR 900.00" },
      ],
      [{ date: "15 Dec 2026", amount: "LKR 388,700.00" }],
      today,
    );

    expect(data.points.map(({ label }) => label)).toEqual(["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    expect(data.points[0].incomeCents).toBe(100_000);
    expect(data.points[5].expensesCents).toBe(38_870_000);
    expect(data.incomeTotalCents).toBe(100_000);
    expect(data.expensesTotalCents).toBe(38_870_000);
    expect(data.scaleMaximumCents).toBe(200_000_000);
  });

  it("uses weekly buckets for the current month", () => {
    const data = buildCashFlowChartData(
      "This month",
      [{ date: "2026-12-15", amount: "LKR 500.00" }],
      [{ date: "2026-12-02", amount: "LKR 250.00" }],
      today,
    );

    expect(data.points.map(({ label }) => label)).toEqual(["1-7", "8-14", "15-21", "22-28", "29-31"]);
    expect(data.points[0].expensesCents).toBe(25_000);
    expect(data.points[2].incomeCents).toBe(50_000);
  });

  it("returns no series totals when dated records are missing or invalid", () => {
    const data = buildCashFlowChartData(
      "Last 6 months",
      [{ date: "2026-02-30", amount: "LKR 1,000.00" }],
      [{ date: "2026-12-01", amount: "—" }],
      today,
    );

    expect(data.incomeTotalCents).toBeNull();
    expect(data.expensesTotalCents).toBeNull();
    expect(data.scaleMaximumCents).toBe(200_000_000);
  });

  it("keeps a dated zero-value expense as available series data", () => {
    const data = buildCashFlowChartData(
      "Last 6 months",
      [],
      [{ date: "2026-07-12", amount: "LKR 0.00" }],
      today,
    );

    expect(data.expensesTotalCents).toBe(0);
    expect(data.points[0].expensesCents).toBe(0);
    expect(data.incomeTotalCents).toBeNull();
  });

  it("maps bill, petty-cash, and preview expense entries into the chart series", () => {
    const expenses = getCashFlowExpenseRecords(
      [["Supplier", "Utilities", "2026-07-12", "For review", "LKR 50.00"]],
      [
        ["2026-07-13", "Bus fare", "Transport", "Cashier", "LKR 15.00"],
        ["2026-07-14", "Cash allocation", "General", "Accountant", "LKR 500.00"],
      ],
      [{ date: "2026-07-15", amount: "LKR 0.00" }],
    );
    const data = buildCashFlowChartData("Last 6 months", [], expenses, today);

    expect(expenses).toHaveLength(3);
    expect(data.expensesTotalCents).toBe(6_500);
    expect(data.points[0].expensesCents).toBe(6_500);
  });

  it("expands the y-axis for values above the default two-million range", () => {
    const data = buildCashFlowChartData(
      "This year",
      [{ date: "2026-01-05", amount: "LKR 2,200,000.00" }],
      [],
      today,
    );

    expect(data.scaleMaximumCents).toBe(250_000_000);
  });
});
