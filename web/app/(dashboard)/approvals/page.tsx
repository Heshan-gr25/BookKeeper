"use client";

import { useQuery } from "@tanstack/react-query";
import { LedgerRecords } from "@/components/branch/ledger-records";
import { approvalPage } from "@/features/workspace/ledger-view";
import { financialValue } from "@/features/workspace/branch-books";
import {
  getWorkspaceJournalById,
  listWorkspaceTenants,
} from "@/lib/api/workspace";
import { CustomSelect } from "@/components/ui/custom-select";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useApproveWorkspaceApprovalMutation,
  useCancelWorkspaceApprovalMutation,
  usePostWorkspaceApprovalMutation,
  useRejectWorkspaceApprovalMutation,
  useResubmitWorkspaceApprovalMutation,
  useWorkspaceAccounts,
  useWorkspaceApprovals,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import type { ApprovalRequestItem } from "@/lib/api/types";
import {
  getWorkspaceAccessMessage,
  getWorkspaceAccessState,
} from "@/lib/subscription-access";
import {
  Button,
  Card,
  Input,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import { Drawer } from "@/components/ui/drawer";
import type { DataTableColumn } from "@/components/ui/data-table";
import { BranchDialog } from "@/components/branch/branch-dialog";

const SELF_APPROVAL_ROLES = ["product_owner", "firm_admin", "branch_admin"];

function errorMessage(error: Error | null | undefined): string | null {
  return error?.message ?? null;
}

export default function ApprovalsPage() {
  const { accessToken, user } = useWorkspaceSession();
  const canApprove = user?.permissions?.includes("journal:approve") ?? false;
  const manager =
    user?.role === "firm_admin" || user?.role === "business_owner";
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [selection, select] = useState("");
  const [stateTab, setStateTab] = useState<string>("all");
  const [rejectApprovalId, setRejectApprovalId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [inspectingJournalId, setInspectingJournalId] = useState<string | null>(
    null,
  );
  const tree = useQuery({
    queryKey: ["workspace", "approval-branches", user?.tenant_id, user?.id],
    queryFn: () => listWorkspaceTenants(accessToken!),
    enabled: manager && Boolean(accessToken),
  });
  const branches = (tree.data?.tenants ?? []).filter(
    (t) => t.type === "branch" && t.status === "active",
  );
  const branchId = manager
    ? branches.find((t) => t.id === selection)?.id
    : undefined;
  const approvalsQuery = useWorkspaceApprovals(
    accessToken,
    canApprove && (!manager || !!branchId),
    branchId,
  );
  const accountsQuery = useWorkspaceAccounts(accessToken, {
    limit: 200,
    offset: 0,
  });
  const journalDetailQuery = useQuery({
    queryKey: ["workspace", "journal-detail", inspectingJournalId, branchId],
    queryFn: () =>
      getWorkspaceJournalById(accessToken!, inspectingJournalId!, branchId),
    enabled: Boolean(accessToken) && Boolean(inspectingJournalId),
  });
  const subscriptionQuery = useWorkspaceSubscription(accessToken, branchId);
  const approve = useApproveWorkspaceApprovalMutation(accessToken, branchId);
  const reject = useRejectWorkspaceApprovalMutation(accessToken, branchId);
  const post = usePostWorkspaceApprovalMutation(accessToken, branchId);
  const cancel = useCancelWorkspaceApprovalMutation(accessToken, branchId);
  const resubmit = useResubmitWorkspaceApprovalMutation(accessToken, branchId);

  const canWrite = user?.permissions?.includes("journal:write") ?? false;
  const canPost = user?.permissions?.includes("journal:post") ?? false;
  const isPrivilegedSubmitter = SELF_APPROVAL_ROLES.includes(user?.role ?? "");
  const mutationPending =
    bulkRunning ||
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
    if (!error || typeof error !== "object" || !("status" in error))
      return false;
    return error.status === 402 || error.status === 403;
  });
  const accessState = getWorkspaceAccessState(
    subscriptionQuery.data,
    [subscriptionQuery.error, approvalsQuery.error, ...accessMutationErrors],
    subscriptionQuery.isLoading || !accessToken,
  );
  const accessMessage = getWorkspaceAccessMessage(accessState);

  const approveLabel = canPost ? "Approve & post" : "Approve";
  const canApproveRow = (item: ApprovalRequestItem) =>
    canApprove &&
    item.state.toLowerCase() === "pending_approval" &&
    (item.submitted_by !== user?.id ||
      isPrivilegedSubmitter ||
      Boolean(item.self_approvable));

  const columns = useMemo<DataTableColumn<ApprovalRequestItem>[]>(
    () => [
      {
        id: "pick",
        header: "Select",
        enableSorting: false,
        cell: ({ row }) =>
          canApproveRow(row.original) ? (
            <input
              type="checkbox"
              aria-label={`Select ${row.original.summary || "journal entry"} for approval`}
              checked={picked.has(row.original.id)}
              onChange={(event) => {
                const next = new Set(picked);
                if (event.target.checked) next.add(row.original.id);
                else next.delete(row.original.id);
                setPicked(next);
              }}
              className="h-4 w-4 accent-[#07865e]"
            />
          ) : null,
      },
      {
        accessorKey: "entity_id",
        header: "Journal",
        cell: ({ row }) => (
          <button
            type="button"
            aria-label={`Inspect journal ${row.original.entity_id.slice(0, 8)}`}
            onClick={() => setInspectingJournalId(row.original.entity_id)}
            className="font-mono text-xs font-semibold text-[#07865e] hover:underline"
          >
            {row.original.entity_id.slice(0, 8)}
          </button>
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
        align: "right",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {financialValue(row.original.amount_lkr)}
          </span>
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
          const canApproveItem =
            canApprove &&
            (!isSubmitter ||
              isPrivilegedSubmitter ||
              Boolean(item.self_approvable));
          const actions = [];

          if (state === "pending_approval" && canApprove) {
            if (canApproveItem) {
              actions.push(
                <Button
                  key="approve"
                  size="sm"
                  variant="primary"
                  disabled={
                    mutationPending || !accessState.canUseApprovalWorkflow
                  }
                  onClick={() => approve.mutate(item.id)}
                >
                  {approveLabel}
                </Button>,
              );
            }
            actions.push(
              <Button
                key="reject"
                size="sm"
                variant="danger"
                disabled={
                  mutationPending || !accessState.canUseApprovalWorkflow
                }
                onClick={() => {
                  setRejectReason("");
                  setRejectApprovalId(item.id);
                }}
              >
                Reject
              </Button>,
            );
          }

          if (state === "approved" && canPost) {
            actions.push(
              <Button
                key="post"
                size="sm"
                variant="primary"
                disabled={
                  mutationPending || !accessState.canUseApprovalWorkflow
                }
                onClick={() => post.mutate(item.id)}
              >
                Post
              </Button>,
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
                disabled={
                  mutationPending || !accessState.canUseApprovalWorkflow
                }
                onClick={() => cancel.mutate(item.id)}
              >
                Cancel
              </Button>,
            );
          }

          if (state === "rejected" && canWrite) {
            actions.push(
              <Button
                key="resubmit"
                size="sm"
                variant="primary"
                disabled={
                  mutationPending || !accessState.canUseApprovalWorkflow
                }
                onClick={() => resubmit.mutate(item.id)}
              >
                Resubmit
              </Button>,
            );
          }

          if (
            actions.length === 0 &&
            state === "pending_approval" &&
            isSubmitter
          ) {
            return (
              <span className="text-xs text-[#6b7d73]">
                Awaiting another reviewer
              </span>
            );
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
      approveLabel,
      canApproveRow,
      picked,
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
    ],
  );

  const { rows, page, filtered } = approvalPage(
    approvalsQuery.data?.approvals ?? [],
    stateTab,
    search,
    offset,
  );
  const approvable = (approvalsQuery.data?.approvals ?? []).filter(
    canApproveRow,
  );
  const pickedRows = approvable.filter((item) => picked.has(item.id));

  const approvePicked = async () => {
    setBulkRunning(true);
    setBulkMessage(null);
    const failed: string[] = [];
    for (const item of pickedRows) {
      try {
        await approve.mutateAsync(item.id);
      } catch (error) {
        failed.push(
          `${item.summary || item.entity_id.slice(0, 8)}: ${error instanceof Error ? error.message : "failed"}`,
        );
      }
    }
    setPicked(new Set());
    setBulkRunning(false);
    const done = pickedRows.length - failed.length;
    setBulkMessage(
      `${done} of ${pickedRows.length} ${canPost ? "approved and posted" : "approved"}.` +
        (failed.length ? ` Not done: ${failed.join("; ")}` : ""),
    );
  };

  const queryError = errorMessage(approvalsQuery.error);
  const actionError = errorMessage(mutationError);
  const visibleError = accessMessage ?? actionError ?? queryError;

  if (!canApprove) {
    return (
      <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5 [overflow-wrap:anywhere]">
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
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5 [overflow-wrap:anywhere]">
      <PageHeader
        title="Approval queue"
        subtitle="Only large entries and manual journals wait here. Invoice receipts and cheque clearances below the branch approval limit post on their own."
      />
      {manager && (
        <CustomSelect
          className="[&_.bk-select-menu]:min-w-full! [&_.bk-select-menu]:w-full! [&_.bk-select-option-label]:whitespace-normal! [&_.bk-select-option-label]:[overflow-wrap:anywhere]"
          ariaLabel="Approval branch"
          variant="form"
          value={branchId ?? ""}
          disabled={mutationPending}
          placeholder={
            tree.isError
              ? "Could not load branches"
              : tree.isLoading
                ? "Loading branches…"
                : branches.length
                  ? "Select a branch"
                  : "No active branches"
          }
          onChange={(id) => {
            select(id);
            setOffset(0);
            setSearch("");
          }}
          options={branches.map((t) => ({ value: t.id, label: t.name }))}
        />
      )}
      <Card className="border-[#ccebd9] bg-[#f6fbf8] py-3">
        <p className="text-xs leading-5 text-[#4a5c53]">
          Only posted entries affect the general ledger. Review the journal
          lines before acting. Posted entries require a reversal to correct.
        </p>
      </Card>
      {visibleError && (
        <Card className="border-[#fecaca] bg-[#fef2f2] py-3" role="alert">
          <p className="text-sm text-[#b91c1c]">{visibleError}</p>
          {queryError && (
            <Button
              className="mt-2"
              size="sm"
              onClick={() => void approvalsQuery.refetch()}
            >
              Try again
            </Button>
          )}
        </Card>
      )}
      {manager && !branchId ? (
        <Card>
          <p role="status">
            {tree.isLoading
              ? "Loading branches…"
              : tree.isError
                ? "Could not load branches."
                : branches.length
                  ? "Select a branch to review its approval requests."
                  : "No active branches available."}
          </p>
          {tree.isError && (
            <Button variant="secondary" onClick={() => void tree.refetch()}>
              Retry branches
            </Button>
          )}
        </Card>
      ) : (
        !approvalsQuery.isError && (
          <Card className="min-w-0 space-y-4">
            <div className="flex flex-wrap gap-3 items-end">
              <label className="flex-auto min-w-0 space-y-1.5 text-xs font-semibold">
                <span className="block">
                  Search loaded requests by journal ID or description
                </span>
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setOffset(0);
                  }}
                  className="min-h-11"
                />
              </label>
              {(search || stateTab !== "all") && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch("");
                    setStateTab("all");
                    setOffset(0);
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
            <div
              role="group"
              aria-label="Approval status"
              className="flex flex-wrap gap-2"
            >
              {(
                [
                  ["all", "All"],
                  ["pending_approval", "Pending"],
                  ["approved", "Approved"],
                  ["rejected", "Rejected"],
                  ["posted", "Posted"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={stateTab === val}
                  onClick={() => {
                    setStateTab(val);
                    setOffset(0);
                  }}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                    stateTab === val
                      ? "bg-[#07865e] text-white"
                      : "border border-[#e2eae5] bg-white text-[#4a5c53] hover:bg-[#f5f8f6]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {approvable.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e2eae5] bg-[#f6fbf8] px-3.5 py-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-[#16261e]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#07865e]"
                    checked={pickedRows.length === approvable.length}
                    onChange={(event) =>
                      setPicked(
                        event.target.checked
                          ? new Set(approvable.map((item) => item.id))
                          : new Set(),
                      )
                    }
                  />
                  Select all {approvable.length} you can approve
                </label>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={
                    !pickedRows.length ||
                    mutationPending ||
                    !accessState.canUseApprovalWorkflow
                  }
                  onClick={() => void approvePicked()}
                >
                  {bulkRunning
                    ? "Working…"
                    : `${approveLabel} selected (${pickedRows.length})`}
                </Button>
              </div>
            )}
            {bulkMessage && (
              <p role="status" className="text-xs text-[#4a5c53]">
                {bulkMessage}
              </p>
            )}
            <LedgerRecords
              amount={(row) => row.amount_lkr}
              loadedRows={filtered}
              columns={columns}
              rows={rows}
              label="loaded approval requests"
              loading={approvalsQuery.isLoading}
              filtered={Boolean(search || stateTab !== "all")}
              page={page}
              onPage={setOffset}
            />
          </Card>
        )
      )}

      <Drawer
        open={Boolean(inspectingJournalId)}
        onClose={() => setInspectingJournalId(null)}
        title="Journal line breakdown"
        subtitle={inspectingJournalId ?? undefined}
      >
        {journalDetailQuery.isLoading ? (
          <p role="status" className="text-sm text-[#6b7d73]">
            Loading journal lines...
          </p>
        ) : journalDetailQuery.data ? (
          <div className="space-y-4">
            <div className="space-y-1 rounded-xl bg-[#f5f8f6] p-3.5 text-xs">
              <p className="font-semibold text-[#16261e]">
                {journalDetailQuery.data.reference || "No reference"} ·{" "}
                <span className="capitalize">
                  {journalDetailQuery.data.state.replace(/_/g, " ")}
                </span>
              </p>
              <p className="text-[#4a5c53]">
                {journalDetailQuery.data.description}
              </p>
            </div>
            <div className="@container/lines overflow-x-auto rounded-xl border border-[#e8eeea]">
              <h3 className="sr-only">Journal lines</h3>
              <table className="w-full text-left text-xs tabular-nums @max-sm/lines:block @max-sm/lines:[&_thead]:sr-only @max-sm/lines:[&_tbody]:block @max-sm/lines:[&_tr]:grid @max-sm/lines:[&_tr]:grid-cols-1 @max-sm/lines:[&_td]:flex @max-sm/lines:[&_td]:justify-between @max-sm/lines:[&_td]:gap-2">
                <thead className="bg-[#f5f8f6] font-semibold text-[#4a5c53]">
                  <tr>
                    <th className="px-3 py-2">Account</th>
                    <th className="px-3 py-2 text-right">Debit</th>
                    <th className="px-3 py-2 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f0]">
                  {(journalDetailQuery.data.line_items ?? []).map((line) => {
                    const acct = (accountsQuery.data?.accounts ?? []).find(
                      (a) => a.id === line.account_id,
                    );
                    return (
                      <tr key={line.id}>
                        <td className="px-3 py-2 text-[#16261e]">
                          {acct
                            ? `${acct.code} · ${acct.name}`
                            : line.account_id.slice(0, 8)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          <span
                            aria-hidden="true"
                            className="hidden @max-sm/lines:block"
                          >
                            Debit
                          </span>
                          {line.debit_credit === "debit"
                            ? financialValue(line.amount)
                            : "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          <span
                            aria-hidden="true"
                            className="hidden @max-sm/lines:block"
                          >
                            Credit
                          </span>
                          {line.debit_credit === "credit"
                            ? financialValue(line.amount)
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div role="alert">
            <p className="text-sm text-[#b91c1c]">
              Could not load journal details.
            </p>
            <Button
              variant="secondary"
              onClick={() => void journalDetailQuery.refetch()}
            >
              Retry details
            </Button>
          </div>
        )}
      </Drawer>
      <BranchDialog
        open={Boolean(rejectApprovalId)}
        onClose={() => setRejectApprovalId(null)}
        title="Reject approval request"
        subtitle="The rejection reason is returned with the journal request."
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!rejectApprovalId || !rejectReason.trim()) return;
            const approvalId = rejectApprovalId;
            const reason = rejectReason.trim();
            setRejectApprovalId(null);
            reject.mutate({ approvalId, reason });
          }}
        >
          <div>
            <label
              htmlFor="approvalRejectReason"
              className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
            >
              Rejection reason *
            </label>
            <Input
              id="approvalRejectReason"
              required
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              placeholder="Explain what needs correction"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRejectApprovalId(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={!rejectReason.trim() || mutationPending}
            >
              Reject request
            </Button>
          </div>
        </form>
      </BranchDialog>
    </div>
  );
}
