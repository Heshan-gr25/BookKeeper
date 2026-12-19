import { describe, expect, it } from "vitest";
import { calculateTrendChange } from "../components/ui/trend-indicator";

describe("calculateTrendChange", () => {
  it("calculates positive changes from a valid prior-period baseline", () => {
    expect(calculateTrendChange(120, 100)).toEqual({
      direction: "up",
      percentage: 20,
    });
  });

  it("calculates negative changes from a valid prior-period baseline", () => {
    expect(calculateTrendChange(80, 100)).toEqual({
      direction: "down",
      percentage: 20,
    });
  });

  it.each([
    ["zero current value", 0, 100],
    ["zero prior baseline", 100, 0],
    ["missing current value", null, 100],
    ["missing prior value", 100, undefined],
    ["non-finite current value", Number.NaN, 100],
  ])("returns a neutral result for %s", (_case, current, previous) => {
    expect(calculateTrendChange(current, previous)).toEqual({
      direction: "neutral",
      reason: "no-prior-data",
    });
  });

  it("reports no change when valid comparison values are equal", () => {
    expect(calculateTrendChange(100, 100)).toEqual({
      direction: "neutral",
      reason: "no-change",
    });
  });
});
