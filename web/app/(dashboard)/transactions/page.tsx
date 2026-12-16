"use client";

import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useSubmitWorkspaceJournalMutation,
  useWorkspaceTransactions,
} from "@/hooks/use-workspace-queries";
import type { WorkspaceTransactionItem } from "@/lib/api/types";
import type { CreateTransactionPayload } from "@/lib/api/workspace";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

const BOOK_TABS: { value: "" | CreateTransactionPayload["book_type"]; label: string }[] = [
  { value: "", label: "All books" },
  { value: "cash", label: "Cash Book" },
  { value: "sales", label: "Sales Book" },
  { value: "petty_cash", label: "Petty Cash" },
  { value: "bank", label: "Bank Book" },
];

export default function TransactionsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { accessToken, user } = useWorkspaceSession();
  const perms = user?.permissions ?? [];
  const canRecord =
    perms.includes("journal:write") ||
    perms.includes("cashbook:write") ||
    perms.includes("sales:write") ||
    perms.includes("pettycash:manage") ||
    perms.includes("bank:reconcile");

  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [bookTab, setBookTab] = useState<"" | CreateTransactionPayload["book_type"]>(
    user?.role === "cashier" ? "cash" : user?.role === "salesperson" ? "sales" : ""
  );
  const [offset, setOffset] = useState(0);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const linkedReference = searchParams.get("search");
    if (linkedReference) setSearch(linkedReference);
    const linkedBook = searchParams.get("book");
    if (
      linkedBook === "cash" ||
      linkedBook === "sales" ||
      linkedBook === "petty_cash" ||
      linkedBook === "bank"
    ) {
      if (user?.role !== "cashier" && user?.role !== "salesperson") {
        setBookTab(linkedBook);
      }
    }
  }, [searchParams, user?.role]);

  const query = useWorkspaceTransactions(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
    status: stateFilter || undefined,
  });
  const submitJournalMutation = useSubmitWorkspaceJournalMutation(accessToken);
  const canSubmit = perms.includes("journal:write");

  const visibleRows = useMemo(() => {
    const rows = query.data?.transactions ?? [];
    if (!bookTab) return rows;
    return rows.filter((r) => r.book_type === bookTab);
  }, [query.data?.transactions, bookTab]);

  const columns = useMemo<DataTableColumn<WorkspaceTransactionItem>[]>(
    () => [
      {
        accessorKey: "reference",
        header: "Reference",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#16261e]">
            {row.original.reference || row.original.id.slice(0, 8)}
          </span>
        ),
      },
      { accessorKey: "description", header: "Description" },
      { accessorKey: "transaction_date", header: "Date" },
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
      ...(canSubmit
        ? [
            {
              id: "actions",
              header: "Actions",
              cell: ({ row }: { row: { original: WorkspaceTransactionItem } }) =>
                row.original.state === "draft" && row.original.journal_entry_id ? (
                  <button
                    type="button"
                    disabled={submitJournalMutation.isPending}
                    onClick={async () => {
                      setFeedback(null);
                      try {
                        await submitJournalMutation.mutateAsync(row.original.journal_entry_id!);
                        setFeedback({ kind: "ok", text: "Submitted to approval queue." });
                      } catch (err) {
                        setFeedback({
                          kind: "err",
                          text:
                            err instanceof Error ? err.message : "Could not submit for approval.",
                        });
                      }
                    }}
                    className="rounded-lg bg-[#07865e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#056b4b] disabled:opacity-50"
                  >
                    Submit for approval
                  </button>
                ) : null,
            },
          ]
        : []),
    ],
    [canSubmit, submitJournalMutation.isPending]
  );

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transactions"
        subtitle="Record and audit Cash, Sales, Petty Cash, and Bank book transactions."
        actions={
          canRecord ? (
            <Link href={bookTab ? `/transactions/new?book=${bookTab}` : "/transactions/new"}>
              <Button variant="primary">
                <Plus className="mr-1.5 h-4 w-4" />
                Record transaction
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

      <div className="flex flex-wrap gap-2">
        {BOOK_TABS.filter((tab) => {
          if (user?.role === "cashier") return tab.value === "cash";
          if (user?.role === "salesperson") return tab.value === "sales";
          return true;
        }).map((tab) => (
          <button
            key={tab.value || "all"}
            type="button"
            onClick={() => {
              setBookTab(tab.value);
              setOffset(0);
              router.replace(tab.value ? `/transactions?book=${tab.value}` : "/transactions", {
                scroll: false,
              });
            }}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
              bookTab === tab.value
                ? "bg-[#07865e] text-white"
                : "border border-[#e2eae5] bg-white text-[#4a5c53] hover:bg-[#f5f8f6]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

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
          data={visibleRows}
          loading={query.isLoading}
          emptyTitle="No transactions found"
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
