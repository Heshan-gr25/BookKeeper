"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useWorkspaceCustomers } from "@/hooks/use-workspace-queries";
import type { WorkspaceCustomerItem } from "@/lib/api/types";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function CustomersPage() {
  const { accessToken } = useWorkspaceSession();
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);

  const query = useWorkspaceCustomers(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
  });

  const columns = useMemo<DataTableColumn<WorkspaceCustomerItem>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#16261e]">{row.original.code}</span>
        ),
      },
      {
        accessorKey: "name",
        header: "Customer",
        cell: ({ row }) => (
          <div>
            <p className="font-semibold text-[#16261e]">{row.original.name}</p>
            <p className="text-xs text-[#6b7d73]">{row.original.email || row.original.phone || "—"}</p>
          </div>
        ),
      },
      { accessorKey: "open_invoices", header: "Open invoices" },
      {
        accessorKey: "outstanding",
        header: "Outstanding",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{formatLKR(row.original.outstanding)}</span>
        ),
      },
      {
        accessorKey: "credit_limit",
        header: "Credit limit",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{formatLKR(row.original.credit_limit)}</span>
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
        title="Customers"
        subtitle="Branch customer directory with live open invoice counts and credit limits."
      />
      <Card>
        <div className="mb-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="Search customers by name, code, or email..."
              className="pl-9"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.customers ?? []}
          loading={query.isLoading}
          emptyTitle="No customers found"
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
