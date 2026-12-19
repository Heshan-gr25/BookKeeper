import { describe, expect, it } from "vitest";
import { needsOpeningCash, openingReminderKey, matchesOpeningRequest } from "../features/workspace/opening-cash-reminder";
import type { DailyCashOpeningSummary } from "../lib/api/workspace";

const missing: DailyCashOpeningSummary = { open_date: "2026-12-19", expected_cash: "0", day_closed: false, has_posted_movements: false };
describe("opening cash reminder", () => {
  it("requires a successful check of an open day", () => {
    expect(needsOpeningCash(undefined, false)).toBe(false);
    expect(needsOpeningCash(missing, true)).toBe(false);
    expect(needsOpeningCash(missing, false)).toBe(true);
    expect(needsOpeningCash({ ...missing, day_closed: true }, false)).toBe(false);
  });
  it("suppresses saved and pending counts, but allows a rejected count to be corrected", () => {
    for (const status of ["pending_approval", "approved", "recorded"]) {
      expect(needsOpeningCash({ ...missing, current: { status } as DailyCashOpeningSummary["current"] }, false)).toBe(false);
    }
    expect(needsOpeningCash({ ...missing, current: { status: "rejected" } as DailyCashOpeningSummary["current"] }, false)).toBe(true);
  });
  it("scopes dismissal to cashier, branch, business day and rejected revision", () => {
    const base = openingReminderKey("u", "b", "2026-12-19");
    for (const key of [openingReminderKey("v", "b", "2026-12-19"), openingReminderKey("u", "c", "2026-12-19"), openingReminderKey("u", "b", "2026-12-20"), openingReminderKey("u", "b", "2026-12-19", "rejected")]) expect(key).not.toBe(base);
  });
  it("rejects stale and cross-branch form links", () => {
    const request = { date: "2026-12-19", tenantID: "b", requestID: "nonce" };
    expect(matchesOpeningRequest(request, "b", request.date)).toBe(true);
    expect(matchesOpeningRequest(request, "c", request.date)).toBe(false);
    expect(matchesOpeningRequest(request, "b", "2026-12-20")).toBe(false);
    expect(matchesOpeningRequest(undefined, "b", request.date)).toBe(false);
  });
});
