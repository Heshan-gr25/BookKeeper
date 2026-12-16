"use client";

import Link from "next/link";
import { Download, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCancelWorkspaceInvoiceMutation,
  useRecordWorkspaceInvoicePaymentMutation,
  useSendWorkspaceInvoiceMutation,
  useWorkspaceInvoices,
} from "@/hooks/use-workspace-queries";
import { downloadWorkspaceInvoicePDF } from "@/lib/api/workspace";
import type { WorkspaceInvoiceItem } from "@/lib/api/types";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function InvoicesPage() {
  const { accessToken, user } = useWorkspaceSession();
  const perms = user?.permissions ?? [];
  const canWrite = perms.includes("sales:write") || perms.includes("journal:write");
  const canPay = canWrite || perms.includes("cashbook:write");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const query = useWorkspaceInvoices(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
    status: statusFilter || undefined,
  });

  const sendMutation = useSendWorkspaceInvoiceMutation(accessToken);
  const cancelMutation = useCancelWorkspaceInvoiceMutation(accessToken);
  const payMutation = useRecordWorkspaceInvoicePaymentMutation(accessToken);

  const busy = sendMutation.isPending || cancelMutation.isPending || payMutation.isPending;

  const runAction = async (okText: string, fn: () => Promise<unknown>) => {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ kind: "ok", text: okText });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Action failed.",
      });
    }
  };

  const columns = useMemo<DataTableColumn<WorkspaceInvoiceItem>[]>(
    () => [
      {
        accessorKey: "invoice_number",
        header: "Invoice #",
        cell: ({ row }) => (
          <Link
            href={`/journals?search=${encodeURIComponent(row.original.invoice_number)}`}
            aria-label={`Find journals for invoice ${row.original.invoice_number}`}
            className="font-mono text-xs font-semibold text-[#07865e] hover:underline"
          >
            {row.original.invoice_number}
          </Link>
        ),
      },
      { accessorKey: "customer_name", header: "Customer" },
      { accessorKey: "invoice_date", header: "Issued" },
      { accessorKey: "due_date", header: "Due" },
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
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => {
          const inv = row.original;
          return (
            <div className="flex flex-wrap gap-1.5">
              {inv.status === "draft" && canWrite && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(`Invoice ${inv.invoice_number} marked as sent.`, () =>
                      sendMutation.mutateAsync(inv.id)
                    )
                  }
                  className="rounded-lg bg-[#07865e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#056b4b] disabled:opacity-50"
                >
                  Send
                </button>
              )}
              {(inv.status === "sent" || inv.status === "partial") && canPay && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const amt = window.prompt(
                      `Payment amount in LKR (outstanding: ${inv.outstanding}):`,
                      inv.outstanding
                    );
                    if (amt && Number(amt) > 0) {
                      runAction(`Payment recorded for ${inv.invoice_number}.`, () =>
                        payMutation.mutateAsync({
                          invoiceId: inv.id,
                          amount: Number(amt).toFixed(2),
                          payment_date: new Date().toISOString().slice(0, 10),
                        })
                      );
                    }
                  }}
                  className="rounded-lg bg-[#16261e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#243b30] disabled:opacity-50"
                >
                  Record payment
                </button>
              )}
              {(inv.status === "draft" || inv.status === "sent") && canWrite && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(`Invoice ${inv.invoice_number} cancelled.`, () =>
                      cancelMutation.mutateAsync(inv.id)
                    )
                  }
                  className="rounded-lg border border-[#f3c6cc] px-2.5 py-1 text-xs font-medium text-[#a32035] hover:bg-[#fdf2f4] disabled:opacity-50"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!accessToken) return;
                  runAction(`Downloaded PDF for ${inv.invoice_number}.`, () =>
                    downloadWorkspaceInvoicePDF(accessToken, inv.id, inv.invoice_number)
                  );
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-medium text-[#16261e] hover:bg-[#f5f8f6]"
              >
                <Download className="h-3 w-3" />
                PDF
              </button>
            </div>
          );
        },
      },
    ],
    [accessToken, busy, canPay, canWrite]
  );

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoices"
        subtitle="Create customer invoices, send them, record payments, and download PDF copies."
        actions={
          canWrite ? (
            <Link href="/invoices/new">
              <Button variant="primary">
                <Plus className="mr-1.5 h-4 w-4" />
                New invoice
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
