import { describe, expect, it } from "vitest";
import { getVatRatePercent } from "../lib/config";

describe("VAT rate settings", () => {
  it("uses the effective 18% rate", () => {
    expect(getVatRatePercent(new Date("2026-12-14"))).toBe(18);
  });

  it("does not apply the rate before its effective date", () => {
    expect(getVatRatePercent(new Date("2025-12-31"))).toBeUndefined();
  });
});
