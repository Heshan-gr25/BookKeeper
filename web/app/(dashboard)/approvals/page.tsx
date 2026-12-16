"use client";

import { useQuery } from "@tanstack/react-query";
import { listWorkspaceTenants } from "@/lib/api/workspace";
import { CustomSelect } from "@/components/ui/custom-select";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useApproveWorkspaceApprovalMutation,
  useCancelWorkspaceApprovalMutation,
  usePostWorkspaceApprovalMutation,
  useRejectWorkspaceApprovalMutation,
  useResubmitWorkspaceApprovalMutation,
  useWorkspaceApprovals,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import type { ApprovalRequestItem } from "@/lib/api/types";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";
import { Button, Card, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";

const WRITE_ROLES = ["product_owner", "firm_admin", "branch_admin", "accountant"];
const POST_ROLES = ["product_owner", "firm_admin", "branch_admin"];
const SELF_APPROVAL_ROLES = ["product_owner", "firm_admin"];

function errorMessage(error: Error | null | undefined): string | null {
  return error?.message ?? null;
}

export default function ApprovalsPage() {
  const { accessToken, user } = useWorkspaceSession();
  const canApprove = user?.permissions?.includes("journal:approve") ?? false;
  const manager = user?.role === "firm_admin" || user?.role === "business_owner";
  const [selection, select] = useState("");
  const tree = useQuery({
    queryKey: ["workspace","approval-branches",user?.tenant_id,user?.id],
    queryFn: () => listWorkspaceTenants(accessToken!),
    enabled: manager && Boolean(accessToken),
  });
  const branches = (tree.data?.tenants ?? []).filter(t => t.type === "branch" && t.status === "active");
  const branchId = manager ? branches.find(t => t.id === selection)?.id : undefined;
  const approvalsQuery = useWorkspaceApprovals(accessToken, canApprove && (!manager || !!branchId), branchId);
  const subscriptionQuery = useWorkspaceSubscription(accessToken, branchId);
  const approve = useApproveWorkspaceApprovalMutation(accessToken, branchId);
  const reject = useRejectWorkspaceApprovalMutation(accessToken, branchId);
  const post = usePostWorkspaceApprovalMutation(accessToken, branchId);
  const cancel = useCancelWorkspaceApprovalMutation(accessToken, branchId);
  const resubmit = useResubmitWorkspaceApprovalMutation(accessToken, branchId);

  const canWrite = WRITE_ROLES.includes(user?.role ?? "");
  const canPost = POST_ROLES.includes(user?.role ?? "");
  const isPrivilegedSubmitter = SELF_APPROVAL_ROLES.includes(user?.role ?? "");
  const mutationPending =
    approve.isPending ||
    reject.isPending ||
    post.isPending ||
    cancel.isPending ||
    resubmit.isPending;
  const mutationErrors = [
    approve.error,
    reject.error,
    post.error,
    cancel.error,
    resubmit.error,
  ];
  const mutationError = mutationErrors.find((error) => error !== null);
  const accessMutationErrors = mutationErrors.filter((error) => {
    if (!error || typeof error !== "object" || !("status" in error)) return false;
    return error.status === 402 || error.status === 403;
  });
  const accessState = getWorkspaceAccessState(
    subscriptionQuery.data,
    [
      subscriptionQuery.error,
      approvalsQuery.error,
      ...accessMutationErrors,
    ],
    subscriptionQuery.isLoading || !accessToken
  );
  const accessMessage = getWorkspaceAccessMessage(accessState);

  const columns = useMemo<DataTableColumn<ApprovalRequestItem>[]>(
    () => [
      {
        accessorKey: "entity_id",
        header: "Journal",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#07865e]">
            {row.original.entity_id.slice(0, 8)}
          </span>
        ),
      },
      {
        accessorKey: "summary",
        header: "Description",
        cell: ({ row }) => (
          <div className="space-y-1">
            <p>{row.original.summary || "Journal entry"}</p>
            {row.original.rejection_reason && (
              <p className="text-xs text-[#b45309]">
                Rejection reason: {row.original.rejection_reason}
              </p>
            )}
          </div>
        ),
      },
      {
        accessorKey: "amount_lkr",
        header: "Amount",
        cell: ({ row }) => (
          <span className="font-mono text-xs">LKR {row.original.amount_lkr}</span>
        ),
      },
      {
        accessorKey: "submitted_at",
        header: "Submitted",
        cell: ({ row }) => {
          const submittedAt = new Date(row.original.submitted_at);
          return Number.isNaN(submittedAt.getTime())
            ? "—"
            : submittedAt.toLocaleDateString("en-GB");
        },
      },
      {
        accessorKey: "state",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.state} />,
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          const state = item.state.toLowerCase();
          const isSubmitter = item.submitted_by === user?.id;
          const canApproveItem = canApprove && (!isSubmitter || isPrivilegedSubmitter);
          const actions = [];

          if (state === "pending_approval" && canApprove) {
            if (canApproveItem) {
              actions.push(
                <Button
                  key="approve"
                  size="sm"
                  variant="primary"
                  disabled={mutationPending || !accessState.canUseApprovalWorkflow}
                  onClick={() => approve.mutate(item.id)}
                >
                  Approve
                </Button>
              );
            }
            actions.push(
              <Button
                key="reject"
                size="sm"
                variant="danger"
                disabled={mutationPending || !accessState.canUseApprovalWorkflow}
                onClick={() => {
                  const reason = window.prompt("Why are you rejecting this journal?");
                  if (reason?.trim()) reject.mutate({ approvalId: item.id, reason: reason.trim() });
                }}
              >
                Reject
              </Button>
            );
          }

          if (state === "approved" && canPost) {
            actions.push(
              <Button
                key="post"
                size="sm"
                variant="primary"
                disabled={mutationPending || !accessState.canUseApprovalWorkflow}
                onClick={() => post.mutate(item.id)}
              >
                Post
              </Button>
            );
          }

          const canCancelState =
            state === "approved"
              ? canApprove || canPost
              : ["pending_approval", "rejected"].includes(state) && canWrite;
          if (canCancelState) {
            actions.push(
              <Button
                key="cancel"
                size="sm"
                variant="secondary"
                disabled={mutationPending || !accessState.canUseApprovalWorkflow}
                onClick={() => cancel.mutate(item.id)}
              >
                Cancel
              </Button>
            );
          }

          if (state === "rejected" && canWrite) {
            actions.push(
              <Button
                key="resubmit"
                size="sm"
                variant="primary"
                disabled={mutationPending || !accessState.canUseApprovalWorkflow}
                onClick={() => resubmit.mutate(item.id)}
              >
                Resubmit
              </Button>
            );
          }

          if (actions.length === 0 && state === "pending_approval" && isSubmitter) {
            return <span className="text-xs text-[#6b7d73]">Awaiting another reviewer</span>;
          }

          return actions.length > 0 ? (
            <div className="flex flex-wrap gap-2">{actions}</div>
          ) : (
            <span className="text-xs text-[#829089]">—</span>
          );
        },
      },
    ],
    [
      approve,
      canApprove,
      canPost,
      canWrite,
      cancel,
      accessState.canUseApprovalWorkflow,
      isPrivilegedSubmitter,
      mutationPending,
      post,
      reject,
      resubmit,
      user?.id,
    ]
  );

  const queryError = errorMessage(approvalsQuery.error);
  const actionError = errorMessage(mutationError);
  const visibleError = accessMessage ?? actionError ?? queryError;

  if (!canApprove) {
    return (
      <div className="space-y-5">
        <PageHeader title="Approval queue" />
        <Card className="border-[#fecaca] bg-[#fef2f2] py-3" role="alert">
          <p className="text-sm text-[#b91c1c]">
            You do not have permission to view journal approvals.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Approval queue"
        subtitle="Review journal entries before they are posted to the ledger."
      />
      {manager && <CustomSelect ariaLabel="Approval branch" variant="form" value={branchId ?? ""} disabled={mutationPending}
        placeholder={tree.isError ? "Could not load branches" : tree.isLoading ? "Loading branches…" : branches.length ? "Select a branch" : "No active branches"}
        onChange={select} options={branches.map(t => ({value:t.id,label:t.name}))} />}
      <Card className="border-[#ccebd9] bg-[#f6fbf8] py-3">
        <p className="text-xs leading-5 text-[#4a5c53]">
          Only posted entries affect the general ledger. Rejected entries return to draft; posted
          entries are immutable and must be corrected with a reversal.
        </p>
      </Card>
      {visibleError && (
        <Card className="border-[#fecaca] bg-[#fef2f2] py-3" role="alert">
          <p className="text-sm text-[#b91c1c]">{visibleError}</p>
          {queryError && (
            <Button className="mt-2" size="sm" onClick={() => void approvalsQuery.refetch()}>
              Try again
            </Button>
          )}
        </Card>
      )}
      <Card>
        {(!manager || branchId) && !approvalsQuery.isError && (
          <DataTable
            columns={columns}
            data={approvalsQuery.data?.approvals ?? []}
            loading={approvalsQuery.isLoading}
            emptyTitle="No journal approvals"
            emptyDescription="Journal entries awaiting review will appear here."
          />
        )}
      </Card>
    </div>
  );
}
