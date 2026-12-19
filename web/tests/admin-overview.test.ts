import { describe, expect, it } from "vitest";
import type { AdminSubscriptionSummary } from "../lib/api/types";
import { getSubscriptionOverview } from "../components/admin/admin-types";

function subscription(
  tenantId: string,
  status: string,
  currentPeriodEnd?: string | null
): AdminSubscriptionSummary {
  return {
    tenant_id: tenantId,
    firm_name: `${tenantId} Holdings`,
    domain: tenantId,
    tenant_status: "active",
    plan: "starter",
    status,
    monthly_price_lkr: "3000.00",
    current_period_end: currentPeriodEnd,
    pending_payments_count: 0,
  };
}

describe("getSubscriptionOverview", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");

  it("counts only active subscriptions ending after now and within 30 days", () => {
    const result = getSubscriptionOverview(
      [
        subscription("tomorrow", "active", "2026-01-02T00:00:00.000Z"),
        subscription("cutoff", "active", "2026-01-31T00:00:00.000Z"),
        subscription("at-now", "active", "2026-01-01T00:00:00.000Z"),
        subscription("past", "active", "2025-12-31T23:59:59.000Z"),
        subscription("after-window", "active", "2026-02-01T00:00:00.000Z"),
        subscription("missing-date", "active", null),
        subscription("invalid-date", "active", "not-a-date"),
        subscription("past-due", "past_due", "2026-01-02T00:00:00.000Z"),
        subscription("expired", "expired", "2026-01-02T00:00:00.000Z"),
        subscription("suspended", "suspended", "2026-01-02T00:00:00.000Z"),
        subscription("unassigned", "unassigned", "2026-01-02T00:00:00.000Z"),
      ],
      now
    );

    expect(result.upcoming.map((item) => item.tenant_id)).toEqual([
      "tomorrow",
      "cutoff",
    ]);
  });

  it("counts inactive attention statuses separately from renewals", () => {
    const result = getSubscriptionOverview(
      [
        subscription("past-due", "past_due", "2026-01-02T00:00:00.000Z"),
        subscription("expired", "expired", "2025-12-31T00:00:00.000Z"),
        subscription("suspended", "suspended", "2026-02-01T00:00:00.000Z"),
        subscription("unassigned", "unassigned", null),
        subscription("cancelled", "cancelled", "2026-01-02T00:00:00.000Z"),
        subscription("active", "active", "2026-01-02T00:00:00.000Z"),
      ],
      now
    );

    expect(result.needsAttentionCount).toBe(4);
    expect(result.upcoming.map((item) => item.tenant_id)).toEqual(["active"]);
  });
});
