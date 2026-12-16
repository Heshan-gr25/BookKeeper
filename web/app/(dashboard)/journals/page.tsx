"use client";

import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useApproveWorkspaceJournalMutation,
  useCancelWorkspaceJournalMutation,
  usePostWorkspaceJournalMutation,
  useRejectWorkspaceJournalMutation,
  useReverseWorkspaceJournalMutation,
  useSubmitWorkspaceJournalMutation,
  useWorkspaceJournals,
} from "@/hooks/use-workspace-queries";
import type { WorkspaceJournalItem } from "@/lib/api/types";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function JournalsPage() {
  const { accessToken, user } = useWorkspaceSession();
  const canWrite = user?.permissions?.includes("journal:write") ?? false;
  const canReverse = canWrite || (user?.permissions?.includes("journal:reverse") ?? false);
  const canApprove = user?.permissions?.includes("journal:approve") ?? false;
  const canPost = user?.permissions?.includes("journal:post") ?? false;

  const [search, setSearch] = useState(() =>
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("search") ?? "" : "",
  );
  const [stateFilter, setStateFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const query = useWorkspaceJournals(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
    status: stateFilter || undefined,
  });

  const submitMutation = useSubmitWorkspaceJournalMutation(accessToken);
  const approveMutation = useApproveWorkspaceJournalMutation(accessToken);
  const rejectMutation = useRejectWorkspaceJournalMutation(accessToken);
  const postMutation = usePostWorkspaceJournalMutation(accessToken);
  const cancelMutation = useCancelWorkspaceJournalMutation(accessToken);
  const reverseMutation = useReverseWorkspaceJournalMutation(accessToken);

  const busy =
    submitMutation.isPending ||
    approveMutation.isPending ||
    rejectMutation.isPending ||
    postMutation.isPending ||
    cancelMutation.isPending ||
    reverseMutation.isPending;

  const runAction = async (label: string, fn: () => Promise<unknown>) => {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ kind: "ok", text: label });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Action failed.",
      });
    }
  };

  const columns = useMemo<DataTableColumn<WorkspaceJournalItem>[]>(
    () => [
      {
        accessorKey: "reference",
        header: "Reference",
        cell: ({ row }) => (
          <Link
            href={`/transactions?search=${encodeURIComponent(row.original.reference)}`}
            aria-label={`Find transactions for journal ${row.original.reference}`}
            className="font-mono text-xs font-semibold text-[#07865e] hover:underline"
          >
            {row.original.reference || row.original.id.slice(0, 8)}
          </Link>
        ),
      },
      { accessorKey: "description", header: "Description" },
      { accessorKey: "entry_date", header: "Entry date" },
      {
        accessorKey: "book_type",
        header: "Book",
        cell: ({ row }) => (
          <span className="capitalize text-[#4a5c53]">
            {row.original.book_type.replace(/_/g, " ")}
          </span>
        ),
      },
      {
        accessorKey: "amount",
        header: "Amount",
        cell: ({ row }) => <span className="font-mono text-xs">{formatLKR(row.original.amount)}</span>,
      },
      {
        accessorKey: "state",
        header: "State",
        cell: ({ row }) => <StatusBadge status={row.original.state} />,
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => {
          const j = row.original;
          return (
            <div className="flex flex-wrap gap-1.5">
              {j.state === "draft" && canWrite && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction("Journal submitted for approval.", () =>
                        submitMutation.mutateAsync(j.id)
                      )
                    }
                    className="rounded-lg bg-[#07865e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#056b4b] disabled:opacity-50"
                  >
                    Submit
                  </button>
                  {canPost && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction("Journal posted directly to general ledger.", () =>
                          postMutation.mutateAsync(j.id)
                        )
                      }
                      className="rounded-lg bg-[#16261e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#243b30] disabled:opacity-50"
                    >
                      Direct Post
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction("Journal cancelled.", () => cancelMutation.mutateAsync(j.id))
                    }
                    className="rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-medium text-[#4a5c53] hover:bg-[#f5f8f6] disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </>
              )}
              {j.state === "pending_approval" && canApprove && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction("Journal approved.", () => approveMutation.mutateAsync(j.id))
                    }
                    className="rounded-lg bg-[#07865e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#056b4b] disabled:opacity-50"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const reason = window.prompt("Rejection reason:");
                      if (reason && reason.trim()) {
                        runAction("Journal rejected.", () =>
                          rejectMutation.mutateAsync({ journalId: j.id, reason: reason.trim() })
                        );
                      }
                    }}
                    className="rounded-lg border border-[#f3c6cc] px-2.5 py-1 text-xs font-medium text-[#a32035] hover:bg-[#fdf2f4] disabled:opacity-50"
                  >
                    Reject
                  </button>
                </>
              )}
              {j.state === "approved" && canPost && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction("Journal posted to general ledger.", () =>
                      postMutation.mutateAsync(j.id)
                    )
                  }
                  className="rounded-lg bg-[#16261e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#243b30] disabled:opacity-50"
                >
                  Post
                </button>
              )}
              {j.state === "posted" && canReverse && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction("Draft reversing entry created.", () =>
                      reverseMutation.mutateAsync(j.id)
                    )
                  }
                  className="rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-medium text-[#16261e] hover:bg-[#f5f8f6] disabled:opacity-50"
                >
                  Reverse
                </button>
              )}
            </div>
          );
        },
      },
    ],
    [busy, canApprove, canPost, canWrite]
  );

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Journal entries"
        subtitle="Create, submit, approve, post, and reverse double-entry ledger entries."
        actions={
          canWrite ? (
            <Link href="/journals/new">
              <Button variant="primary">
                <Plus className="mr-1.5 h-4 w-4" />
                New journal entry
              </Button>
            </Link>
          ) : undefined
        }
      />

      {feedback && (
        <Card
          className={
            feedback.kind === "ok"
              ? "border-[#ccebd9] bg-[#e9f6ef] py-2.5 text-xs font-medium text-[#056b4b]"
              : "border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]"
          }
        >
          {feedback.text}
        </Card>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="Search by reference or description..."
              className="pl-9"
            />
          </div>
          <div className="w-[190px]">
            <CustomSelect
              value={stateFilter}
              onChange={(val) => {
                setStateFilter(val);
                setOffset(0);
              }}
              options={[
                { value: "", label: "All states" },
                { value: "draft", label: "Draft" },
                { value: "pending_approval", label: "Pending approval" },
                { value: "approved", label: "Approved" },
                { value: "posted", label: "Posted" },
                { value: "cancelled", label: "Cancelled" },
              ]}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.journals ?? []}
          loading={query.isLoading}
          emptyTitle="No journal entries found"
          serverPagination={
            pagination
              ? {
                  total: pagination.total,
                  limit: pagination.limit,
                  offset: pagination.offset,
                  onPageChange: setOffset,
                }
              : undefined
          }
        />
      </Card>
    </div>
  );
}
