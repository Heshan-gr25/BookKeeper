"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useWorkspaceAccounts } from "@/hooks/use-workspace-queries";
import type { WorkspaceAccountItem } from "@/lib/api/types";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function AccountsPage() {
  const { accessToken } = useWorkspaceSession();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [offset, setOffset] = useState(0);

  const query = useWorkspaceAccounts(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
    status: typeFilter || undefined,
  });

  const columns = useMemo<DataTableColumn<WorkspaceAccountItem>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#16261e]">{row.original.code}</span>
        ),
      },
      { accessorKey: "name", header: "Account name" },
      {
        accessorKey: "type",
        header: "Type",
        cell: ({ row }) => <span className="capitalize text-[#4a5c53]">{row.original.type}</span>,
      },
      {
        accessorKey: "opening_balance",
        header: "Opening balance",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{formatLKR(row.original.opening_balance)}</span>
        ),
      },
      {
        accessorKey: "is_active",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.is_active ? "active" : "inactive"} />,
      },
    ],
    []
  );

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Chart of accounts"
        subtitle="Review the accounts used by journal entries and reports. Balances are derived from posted ledger activity."
      />
      <Card className="border-[#ccebd9] bg-[#f6fbf8] py-3">
        <p className="text-xs leading-5 text-[#4a5c53]">Opening balances are shown separately from posted activity. Account maintenance and ledger balance drill-down are not available in this view; use Journal entries to review posted activity.</p>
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
              placeholder="Search by account code or name..."
              className="pl-9"
            />
          </div>
          <div className="w-[180px]">
            <CustomSelect
              value={typeFilter}
              onChange={(val) => {
                setTypeFilter(val);
                setOffset(0);
              }}
              options={[
                { value: "", label: "All types" },
                { value: "asset", label: "Asset" },
                { value: "liability", label: "Liability" },
                { value: "equity", label: "Equity" },
                { value: "revenue", label: "Revenue" },
                { value: "expense", label: "Expense" },
              ]}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.accounts ?? []}
          loading={query.isLoading}
          emptyTitle="No accounts found"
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
