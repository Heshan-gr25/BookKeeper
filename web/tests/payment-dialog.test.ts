import { describe, expect, it } from "vitest";
import { normalizePaymentAmount } from "../features/workspace/branch-books";

describe("payment amount normalization", () => {
  it("normalizes whole and decimal values without floating point arithmetic", () => {
    expect(normalizePaymentAmount("125")).toBe("125.00");
    expect(normalizePaymentAmount("125.5")).toBe("125.50");
    expect(normalizePaymentAmount(" 125.50 ")).toBe("125.50");
    expect(normalizePaymentAmount(".5")).toBe("0.50");
    expect(normalizePaymentAmount("125.")).toBe("125.00");
  });

  it("rejects invalid and over-precise values", () => {
    expect(normalizePaymentAmount("")).toBeNull();
    expect(normalizePaymentAmount("-1")).toBeNull();
    expect(normalizePaymentAmount("1.001")).toBeNull();
    expect(normalizePaymentAmount("1e3")).toBeNull();
  });
});
