"use client";

import Link from "next/link";
import { canEnterInvoices } from "@/features/workspace/invoice-access";
import { Download, Plus } from "lucide-react";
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
import { Register } from "@/components/branch/register";
import { InvoiceCollectionDialog } from "@/components/branch/invoice-collection-dialog";
import { useLedgerFilters } from "@/components/branch/ledger-records";
import type { DataTableColumn } from "@/components/ui/data-table";
import {
  Button,
  Card,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";

import { financialValue } from "@/features/workspace/branch-books";

const PAGE_SIZE = 25;

export default function InvoicesPage() {
  const { accessToken, user } = useWorkspaceSession();
  const perms = user?.permissions ?? [];
  const canWrite = canEnterInvoices(perms);
  const canPay = canWrite;

  const filters = useLedgerFilters();
  const { offset, search, status: statusFilter } = filters;
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
  const [paymentInvoice, setPaymentInvoice] =
    useState<WorkspaceInvoiceItem | null>(null);

  const query = useWorkspaceInvoices(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
    status: statusFilter || undefined,
  });

  const sendMutation = useSendWorkspaceInvoiceMutation(accessToken);
  const cancelMutation = useCancelWorkspaceInvoiceMutation(accessToken);
  const payMutation = useRecordWorkspaceInvoicePaymentMutation(accessToken);

  const busy =
    sendMutation.isPending || cancelMutation.isPending || payMutation.isPending;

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
      { accessorKey: "invoice_type", header: "Terms", cell: ({ row }) => row.original.invoice_type === "cash" ? "Due now" : "Credit" },
      { accessorKey: "pending_amount", header: "Pending collections", align: "right", cell: ({ row }) => financialValue(row.original.pending_amount ?? "0") },
      {accessorKey:"pending_cheque_amount",header:"Cheques pending",align:"right",cell:({row})=>financialValue(row.original.pending_cheque_amount??"0")},
      {accessorKey:"discount_amount",header:"Discount",align:"right",cell:({row})=>financialValue(row.original.discount_amount??"0")},
      { accessorKey: "invoice_date", header: "Invoice date" },
      {
        accessorKey: "due_date",
        header: "Due date",
        cell: ({ row }) => row.original.due_date || "Unavailable",
      },
      {
        accessorKey: "total_amount",
        align: "right",
        header: "Total",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {financialValue(row.original.total_amount)}
          </span>
        ),
      },
      {
        accessorKey: "paid_amount",
        header: "Paid",
        align: "right",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {financialValue(row.original.paid_amount)}
          </span>
        ),
      },
      {
        accessorKey: "outstanding",
        align: "right",
        header: "Outstanding",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {financialValue(row.original.outstanding)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <>
            <StatusBadge status={row.original.status} />
            {row.original.status === "partial" && (
              <span className="block text-xs">Partially paid</span>
            )}
          </>
        ),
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
                    runAction(
                      `Invoice ${inv.invoice_number} marked as sent.`,
                      () => sendMutation.mutateAsync(inv.id),
                    )
                  }
                  className="rounded-lg bg-[#07865e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#056b4b] disabled:opacity-50"
                >
                  Send
                </button>
              )}
              {inv.status !== "draft" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPaymentInvoice(inv)}
                    className="rounded-lg bg-[#16261e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#243b30] disabled:opacity-50"
                  >
                    {canPay && (inv.status === "sent" || inv.status === "partial") ? "Record payment" : "View payments"}
                  </button>
                )}
              {(inv.status === "draft" || inv.status === "sent") &&
                canWrite && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        `Invoice ${inv.invoice_number} cancelled.`,
                        () => cancelMutation.mutateAsync(inv.id),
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
                    downloadWorkspaceInvoicePDF(
                      accessToken,
                      inv.id,
                      inv.invoice_number,
                    ),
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
    [accessToken, busy, canPay, canWrite],
  );

  const pagination = query.data?.pagination;

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5 [overflow-wrap:anywhere]">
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
          role={feedback.kind === "ok" ? "status" : "alert"}
          className={
            feedback.kind === "ok"
              ? "border-[#ccebd9] bg-[#e9f6ef] py-2.5 text-xs font-medium text-[#056b4b]"
              : "border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]"
          }
        >
          {feedback.text}
        </Card>
      )}
      {busy && <p role="status">Updating invoice…</p>}{" "}
      <Card className="min-w-0">
        <Register
          label="invoices"
          searchLabel="Search by invoice number or customer"
          filters={filters}
          options={[
            { value: "", label: "All statuses" },
            { value: "draft", label: "Draft" },
            { value: "sent", label: "Sent" },
            { value: "partial", label: "Partially paid" },
            { value: "paid", label: "Paid" },
            { value: "cancelled", label: "Cancelled" },
          ]}
          columns={columns}
          rows={query.data?.invoices ?? []}
          page={pagination}
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      </Card>
      {paymentInvoice && (
        <InvoiceCollectionDialog
          key={paymentInvoice.id}
          invoice={query.data?.invoices.find((item) => item.id === paymentInvoice.id) ?? paymentInvoice}
          pending={payMutation.isPending}
          canCollect={canPay}
          onClose={() => setPaymentInvoice(null)}
          onSubmit={async (payload) => {
            try {
              const result = await payMutation.mutateAsync({ invoiceId: paymentInvoice.id, ...payload });
              setFeedback({
                kind: "ok",
                text: `Receipt submitted for ${paymentInvoice.invoice_number}; payment is confirmed after posting.`,
              });
              return result;
            } catch (err) {
              throw err instanceof Error
                ? err
                : new Error("Could not record payment.");
            }
          }}
        />
      )}
    </div>
  );
}
