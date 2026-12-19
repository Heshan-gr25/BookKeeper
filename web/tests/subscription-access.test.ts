import { describe, expect, it } from "vitest";
import type { SubscriptionItem } from "../lib/api/types";
import { getWorkspaceAccessState } from "../lib/subscription-access";

const activeSubscription: SubscriptionItem = {
  id: "subscription-1",
  tenant_id: "tenant-1",
  plan: "professional",
  status: "active",
  monthly_price_lkr: "3000",
  current_period_start: "2026-01-01",
  current_period_end: "2026-12-31",
  read_only: false,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};

describe("workspace subscription access", () => {
  it("blocks writes when there is no assigned subscription", () => {
    expect(getWorkspaceAccessState(null)).toMatchObject({
      kind: "missing",
      canWrite: false,
      canUseApprovalWorkflow: false,
    });
  });

  it("reports access as unavailable when the subscription check fails", () => {
    const error = Object.assign(new Error("subscription service unavailable"), { status: 500 });

    expect(getWorkspaceAccessState(null, error)).toMatchObject({
      kind: "unavailable",
      canWrite: false,
      canUseApprovalWorkflow: false,
    });
  });

  it("allows writes for an active subscription", () => {
    expect(getWorkspaceAccessState(activeSubscription)).toMatchObject({
      kind: "writable",
      canWrite: true,
      canUseApprovalWorkflow: true,
    });
  });

  it.each([
    ["read-only flag", { ...activeSubscription, read_only: true }],
    ["expired status", { ...activeSubscription, status: "expired" as const }],
  ])("blocks writes for a subscription in %s mode", (_name, subscription) => {
    expect(getWorkspaceAccessState(subscription)).toMatchObject({
      kind: "read-only",
      canWrite: false,
      canUseApprovalWorkflow: false,
    });
  });

  it("distinguishes a feature denial from read-only mode", () => {
    const error = Object.assign(new Error("subscription plan does not include this feature"), {
      status: 403,
      details: { error: "subscription plan does not include this feature" },
    });

    expect(getWorkspaceAccessState(activeSubscription, error)).toMatchObject({
      kind: "feature-denied",
      canWrite: true,
      canUseApprovalWorkflow: false,
    });
  });

  it("treats a payment-required response as read-only", () => {
    const error = Object.assign(new Error("subscription expired"), { status: 402 });

    expect(getWorkspaceAccessState(activeSubscription, error)).toMatchObject({
      kind: "read-only",
      canWrite: false,
      canUseApprovalWorkflow: false,
    });
  });

  it("prioritizes read-only state over feature denial", () => {
    const featureDenied = Object.assign(new Error("feature unavailable"), {
      status: 403,
      details: { error: "subscription plan does not include this feature" },
    });

    expect(
      getWorkspaceAccessState({ ...activeSubscription, read_only: true }, featureDenied)
    ).toMatchObject({ kind: "read-only", canWrite: false });
  });

  it("prioritizes a payment-required mutation error over a feature denial", () => {
    const featureDenied = Object.assign(new Error("feature unavailable"), {
      status: 403,
      details: { error: "subscription plan does not include this feature" },
    });
    const readOnly = Object.assign(new Error("subscription expired"), { status: 402 });

    expect(getWorkspaceAccessState(activeSubscription, [featureDenied, readOnly])).toMatchObject({
      kind: "read-only",
      canWrite: false,
    });
  });
});
