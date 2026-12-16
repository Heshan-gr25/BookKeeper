import { describe, expect, it } from "vitest";
import { csvLabel, reportPeriod } from "../features/workspace/report-display";
import { financialValue } from "../features/workspace/branch-books";

describe("Branch report display", () => {
  it("uses returned as-of dates without a time-zone conversion", () => {
    expect(reportPeriod({ as_of: "2026-01-01" })).toBe("As of 2026-01-01");
  });
  it("uses both boundaries for a period", () => {
    expect(reportPeriod({ from: "2025-12-01", to: "2026-01-02" })).toBe("2025-12-01 to 2026-01-02");
  });
  it("does not invent a missing period", () => {
    expect(reportPeriod({ from: "", to: "2026-01-02" })).toBe("Period unavailable");
    expect(reportPeriod()).toBe("Period unavailable");
  });
  it("keeps commas and double quotes in one CSV label", () => {
    expect(csvLabel('Shop, "West"')).toBe('"Shop, ""West"""');
  });
  it("distinguishes unavailable values from actual zero", () => {
    expect(financialValue(null)).toBe("Unavailable");
    expect(financialValue("0.00")).toBe("LKR 0.00");
  });
});
