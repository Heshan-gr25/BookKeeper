"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useWorkspaceInvoices } from "@/hooks/use-workspace-queries";
import type { WorkspaceInvoiceItem } from "@/lib/api/types";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function InvoicesPage() {
  const { accessToken } = useWorkspaceSession();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [offset, setOffset] = useState(0);

  const query = useWorkspaceInvoices(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
    status: statusFilter || undefined,
  });

  const columns = useMemo<DataTableColumn<WorkspaceInvoiceItem>[]>(
    () => [
      {
        accessorKey: "invoice_number",
        header: "Invoice #",
        cell: ({ row }) => (
          <Link href={`/journals?search=${encodeURIComponent(row.original.invoice_number)}`} aria-label={`Find journal entries for invoice ${row.original.invoice_number}`} className="font-mono text-xs font-semibold text-[#07865e] hover:underline">
            {row.original.invoice_number}
          </Link>
        ),
      },
      { accessorKey: "customer_name", header: "Customer" },
      { accessorKey: "invoice_date", header: "Issued" },
      { accessorKey: "due_date", header: "Due date" },
      {
        accessorKey: "total_amount",
        header: "Total",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{formatLKR(row.original.total_amount)}</span>
        ),
      },
      {
        accessorKey: "outstanding",
        header: "Outstanding",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{formatLKR(row.original.outstanding)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
    ],
    []
  );

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoices"
        subtitle="Track customer invoices, due dates, payments, and outstanding LKR balances."
      />
      <Card className="border-[#ccebd9] bg-[#f6fbf8] py-3">
        <p className="text-xs leading-5 text-[#4a5c53]">Invoice posting and payment allocation are not available in this workspace yet. Balances are read-only. Select an invoice number to search journals for a matching reference.</p>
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
              placeholder="Search by invoice number or customer..."
              className="pl-9"
            />
          </div>
          <div className="w-[180px]">
            <CustomSelect
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setOffset(0);
              }}
              options={[
                { value: "", label: "All statuses" },
                { value: "draft", label: "Draft" },
                { value: "sent", label: "Sent" },
                { value: "partial", label: "Partial" },
                { value: "paid", label: "Paid" },
                { value: "cancelled", label: "Cancelled" },
              ]}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.invoices ?? []}
          loading={query.isLoading}
          emptyTitle="No invoices found"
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
