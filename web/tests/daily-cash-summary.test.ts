import { describe, expect, it } from "vitest";
import { cashDayState, countDifference, denominationTotal } from "../features/workspace/daily-cash-summary";
import { dailyCashCloseSchema } from "../lib/validation/schemas";

describe("daily cash summary", () => {
  it("offers an action only for open days and rejected counts", () => {
    expect(cashDayState().action).toBe("Count drawer");
    expect(cashDayState({ status: "rejected" }).action).toBe("Recount drawer");
    expect(cashDayState({ status: "pending_approval" }).action).toBeNull();
    expect(cashDayState({ status: "closed" }).action).toBeNull();
  });
  it("keeps an unknown count separate from a genuine zero", () => {
    expect(countDifference("", "0", "500")).toBeNull();
    expect(countDifference("0", "0", "500")).toEqual({ difference: "0.00", needsReview: false });
    expect(dailyCashCloseSchema.safeParse({ counted_cash: "", notes: "" }).success).toBe(false);
    expect(dailyCashCloseSchema.safeParse({ counted_cash: "0", notes: "" }).success).toBe(true);
  });
  it("compares large exact-cent differences and the review boundary", () => {
    expect(countDifference("9999999999999.99", "9999999999999.98", "0")).toEqual({ difference: "0.01", needsReview: true });
    expect(countDifference("4500", "5000", "500")).toEqual({ difference: "-500.00", needsReview: false });
    expect(countDifference("4499.99", "5000", "500")).toEqual({ difference: "-500.01", needsReview: true });
    expect(countDifference("1.001", "0", "500")).toBeNull();
  });
  it("adds note quantities and coins without rounding or accepting fractional notes", () => {
    expect(denominationTotal({ 5000: "1", 100: "2" }, "0.05")).toBe("5200.05");
    expect(denominationTotal({}, "")).toBe("0.00");
    expect(denominationTotal({ 100: "1.5" }, "0")).toBeNull();
    expect(denominationTotal({}, "0.001")).toBeNull();
    expect(denominationTotal({ 5000: "9999999999" }, "0")).toBeNull();
  });
});
