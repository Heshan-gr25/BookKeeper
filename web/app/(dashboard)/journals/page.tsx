"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useWorkspaceJournals } from "@/hooks/use-workspace-queries";
import type { WorkspaceJournalItem } from "@/lib/api/types";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function JournalsPage() {
  const { accessToken } = useWorkspaceSession();
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [offset, setOffset] = useState(0);

  const query = useWorkspaceJournals(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
    status: stateFilter || undefined,
  });

  const columns = useMemo<DataTableColumn<WorkspaceJournalItem>[]>(
    () => [
      {
        accessorKey: "reference",
        header: "Reference",
        cell: ({ row }) => (
          <Link href={`/transactions?search=${encodeURIComponent(row.original.reference)}`} aria-label={`Find transactions for journal ${row.original.reference}`} className="font-mono text-xs font-semibold text-[#07865e] hover:underline">
            {row.original.reference}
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
    ],
    []
  );

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Journal entries"
        subtitle="Double-entry ledger entries across Cash, Sales, Petty Cash, and Bank books."
      />
      <Card className="border-[#ccebd9] bg-[#f6fbf8] py-3">
        <p className="text-xs leading-5 text-[#4a5c53]">Posted entries are the ledger source of truth. This list is read-only. Select a reference to find a related transaction; correct posted entries through a reversal or adjustment.</p>
      </Card>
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
