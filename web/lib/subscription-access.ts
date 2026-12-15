import type { SubscriptionItem } from "./api/types";

export interface WorkspaceAccessState {
  kind:
    | "loading"
    | "missing"
    | "read-only"
    | "feature-denied"
    | "forbidden"
    | "unavailable"
    | "writable";
  canWrite: boolean;
  canUseApprovalWorkflow: boolean;
}

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
  return typeof error.status === "number" ? error.status : undefined;
}

function isFeatureDenied(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("details" in error)) return false;
  const details = error.details;
  return (
    typeof details === "object" &&
    details !== null &&
    "error" in details &&
    details.error === "subscription plan does not include this feature"
  );
}

export function getWorkspaceAccessState(
  subscription: SubscriptionItem | null | undefined,
  error?: unknown,
  loading = false
): WorkspaceAccessState {
  if (loading) {
    return { kind: "loading", canWrite: false, canUseApprovalWorkflow: false };
  }

  const status = getErrorStatus(error);
  if (status === 402) {
    return { kind: "read-only", canWrite: false, canUseApprovalWorkflow: false };
  }
  if (status === 403) {
    return isFeatureDenied(error)
      ? { kind: "feature-denied", canWrite: true, canUseApprovalWorkflow: false }
      : { kind: "forbidden", canWrite: true, canUseApprovalWorkflow: false };
  }
  if (error) {
    return { kind: "unavailable", canWrite: false, canUseApprovalWorkflow: false };
  }
  if (!subscription) {
    return { kind: "missing", canWrite: false, canUseApprovalWorkflow: false };
  }
  if (subscription.read_only || subscription.status !== "active") {
    return { kind: "read-only", canWrite: false, canUseApprovalWorkflow: false };
  }
  return { kind: "writable", canWrite: true, canUseApprovalWorkflow: true };
}

export function getWorkspaceAccessMessage(state: WorkspaceAccessState): string | null {
  switch (state.kind) {
    case "missing":
      return "No subscription is assigned. Your workspace is read-only; contact your firm administrator.";
    case "read-only":
      return "Your subscription is read-only. Renew or verify a payment to restore write access.";
    case "feature-denied":
      return "Approval workflow is not included in this plan. Contact your firm administrator about an upgrade.";
    case "forbidden":
      return "This workspace request is not permitted. Check your permissions or contact your administrator.";
    case "unavailable":
      return "Workspace access could not be verified. Try again.";
    case "loading":
    case "writable":
      return null;
  }
}
