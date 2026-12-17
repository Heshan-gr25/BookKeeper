import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyCashOpeningSchema } from "../lib/validation/schemas";
import { cashOpeningDifference, colomboBusinessDate } from "../lib/cash-opening";
import { getDailyCashOpening, submitDailyCashOpening, reviewDailyCashOpening } from "../lib/api/workspace";

afterEach(() => vi.unstubAllGlobals());

describe("daily cash opening", () => {
  it("uses the Sri Lanka business date around UTC midnight", () => {
    expect(colomboBusinessDate(new Date("2026-12-17T20:00:00Z"))).toBe("2026-12-18");
  });
  it("compares exact cents including large counts", () => {
    expect(cashOpeningDifference("0", "0.00")).toBe("0.00");
    expect(cashOpeningDifference("9999999999999.99", "9999999999999.98")).toBe("0.01");
    expect(cashOpeningDifference("100", "100.01")).toBe("-0.01");
    expect(cashOpeningDifference("", "100")).toBeNull();
  });
  it("accepts zero and variable daily counts while rejecting invalid money", () => {
    for (const counted_cash of ["0", "0.01", "12345.67"]) {
      expect(dailyCashOpeningSchema.safeParse({ counted_cash, notes: "" }).success).toBe(true);
    }
    for (const counted_cash of ["", "-1", "1.001", "1e2", "10000000000000"]) {
      expect(dailyCashOpeningSchema.safeParse({ counted_cash, notes: "" }).success).toBe(false);
    }
  });
  it("sends authenticated decimal-string counts and scoped review requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await getDailyCashOpening("cash-token", "2026-01-02");
    const payload = { open_date: "2026-01-02", counted_cash: "9999999999999.99", notes: "Morning count" };
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    await submitDailyCashOpening("cash-token", payload);
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    await reviewDailyCashOpening("cash-token", "opening-id", "approve");
    const [readURL, readInit] = fetchMock.mock.calls[0];
    expect(readURL).toContain("/daily-opening?date=2026-01-02");
    expect(readInit.headers).toMatchObject({ "X-Auth-Scope": "workspace", Authorization: "Bearer cash-token" });
    expect(fetchMock.mock.calls[1][1].body).toBe(JSON.stringify(payload));
    expect(fetchMock.mock.calls[2][0]).toContain("/daily-opening/opening-id/approve");
    expect(fetchMock.mock.calls[2][1].method).toBe("POST");
  });
});
