"use client";

import Link from "next/link";
import { canEnterInvoices, invoiceOverdueDays } from "@/features/workspace/invoice-access";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCancelWorkspaceInvoiceMutation,
  useFinancialOverview,
  useSendWorkspaceInvoiceMutation,
  useWorkspaceInvoices,
} from "@/hooks/use-workspace-queries";
import { TransactionVoucherActions } from "@/components/branch/transaction-voucher-actions";
import { RowActionsMenu, type RowAction } from "@/components/branch/row-actions-menu";
import { colomboBusinessDate } from "@/lib/cash-opening";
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

/** Sub-line amounts drop the currency prefix the main figure already shows. */
const amountOnly = (value: string) => financialValue(value).replace(/^LKR\s*/, "");

export default function InvoicesPage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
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

  const overview = useFinancialOverview(accessToken, tenant?.id ?? user?.tenant_id);
  const today = colomboBusinessDate();

  const sendMutation = useSendWorkspaceInvoiceMutation(accessToken);
  const cancelMutation = useCancelWorkspaceInvoiceMutation(accessToken);

  const busy = sendMutation.isPending || cancelMutation.isPending;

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
        header: "Invoice",
        cell: ({ row }) => (
          <Link
            href={`/journals?search=${encodeURIComponent(row.original.invoice_number)}`}
            aria-label={`Find journals for invoice ${row.original.invoice_number}`}
            className="whitespace-nowrap font-semibold text-[#07865e] [overflow-wrap:normal] hover:underline"
          >
            {row.original.invoice_number}
          </Link>
        ),
      },
      {
        accessorKey: "customer_name",
        header: "Customer",
        cell: ({ row }) => (
          <div className="min-w-32">
            <span className="block font-medium text-[#16261e]">
              {row.original.customer_name || "Unknown customer"}
            </span>
            <span className="block text-xs text-[#6b7c73]">
              {row.original.invoice_type === "cash" ? "Due now" : "Credit"}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "invoice_date",
        header: "Issued",
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{row.original.invoice_date}</span>
        ),
      },
      {
        accessorKey: "due_date",
        header: "Due",
        cell: ({ row }) => {
          const late = invoiceOverdueDays(row.original.status, row.original.due_date, today);
          return (
            <div className="whitespace-nowrap">
              <span className="block">{row.original.due_date || "Unavailable"}</span>
              {late > 0 && (
                <span className="block text-xs font-semibold text-[#a32035]">
                  {late} {late === 1 ? "day" : "days"} overdue
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "total_amount",
        align: "right",
        header: "Total",
        cell: ({ row }) => {
          const discount = row.original.discount_amount ?? "0";
          return (
            <div className="tabular-nums">
              <span className="block">{financialValue(row.original.total_amount)}</span>
              {Number(discount) > 0 && (
                <span className="block text-xs text-[#6b7c73]">
                  incl. {amountOnly(discount)} discount
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "paid_amount",
        header: "Paid",
        align: "right",
        cell: ({ row }) => (
          <span className="tabular-nums">{financialValue(row.original.paid_amount)}</span>
        ),
      },
      {
        accessorKey: "outstanding",
        align: "right",
        header: "Outstanding",
        cell: ({ row }) => {
          const inv = row.original;
          const pending = inv.pending_amount ?? "0";
          const cheques = inv.pending_cheque_amount ?? "0";
          const open = inv.status !== "cancelled" && Number(inv.outstanding) > 0;
          return (
            <div className="tabular-nums">
              <span className={"block " + (open ? "font-semibold text-[#16261e]" : "text-[#6b7c73]")}>
                {financialValue(inv.outstanding)}
              </span>
              {Number(cheques) > 0 && (
                <span className="block text-xs text-[#b45309]">
                  {amountOnly(cheques)} in cheques
                </span>
              )}
              {Number(pending) > 0 && (
                <span className="block text-xs text-[#b45309]">
                  {amountOnly(pending)} pending
                </span>
              )}
            </div>
          );
        },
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
          const more: RowAction[] = [];
          if (inv.status === "draft" && canWrite)
            more.push({
              label: "Mark as sent",
              disabled: busy,
              onSelect: () =>
                void runAction(`Invoice ${inv.invoice_number} marked as sent.`, () =>
                  sendMutation.mutateAsync(inv.id),
                ),
            });
          if ((inv.status === "draft" || inv.status === "sent") && canWrite)
            more.push({
              label: "Cancel invoice",
              danger: true,
              disabled: busy,
              onSelect: () => {
                if (
                  !window.confirm(
                    `Cancel invoice ${inv.invoice_number} for ${inv.customer_name}? This cannot be undone.`,
                  )
                )
                  return;
                void runAction(`Invoice ${inv.invoice_number} cancelled.`, () =>
                  cancelMutation.mutateAsync(inv.id),
                );
              },
            });
          const primary =
            "inline-flex h-8 items-center whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50 [overflow-wrap:normal]";
          return (
            <div className="flex items-center gap-1">
              {inv.status === "draft" ? (
                canWrite && (
                  <Link
                    className={primary + " bg-[#07865e] text-white hover:bg-[#056b4b]"}
                    href={`/invoices/${encodeURIComponent(inv.invoice_number)}/payment`}
                  >
                    Continue to payment
                  </Link>
                )
              ) : canPay && (inv.status === "sent" || inv.status === "partial") ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPaymentInvoice(inv)}
                  className={primary + " bg-[#16261e] text-white hover:bg-[#243b30]"}
                >
                  Record payment
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPaymentInvoice(inv)}
                  className={primary + " border border-[#d6e2dc] text-[#16261e] hover:bg-[#f5f8f6]"}
                >
                  Payments
                </button>
              )}
              <TransactionVoucherActions
                compact
                id={inv.id}
                reference={inv.invoice_number}
                kind="invoice"
                date={inv.invoice_date}
              />
              <RowActionsMenu
                label={`More actions for invoice ${inv.invoice_number}`}
                actions={more}
              />
            </div>
          );
        },
      },
    ],
    [accessToken, busy, canPay, canWrite, today],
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
      {busy && (
        <p role="status" className="text-xs text-[#6b7c73]">
          Updating invoice…
        </p>
      )}
      {overview.data && (
        <section aria-label="Invoice totals" className="space-y-2">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Billed", value: overview.data.total_billed, note: `${overview.data.invoice_count} issued ${overview.data.invoice_count === 1 ? "invoice" : "invoices"}` },
              { label: "Collected", value: overview.data.total_paid },
              { label: "Outstanding", value: overview.data.outstanding, strong: true },
              { label: "Cheques pending", value: overview.data.pending_cheques },
            ].map((stat) => (
              <Card key={stat.label} className="min-w-0 py-4">
                <p className="text-xs font-semibold text-[#6b7c73]">{stat.label}</p>
                <p
                  className={
                    "mt-1 text-lg font-semibold tabular-nums " +
                    (stat.strong ? "text-[#a32035]" : "text-[#16261e]")
                  }
                >
                  {financialValue(stat.value)}
                </p>
                {stat.note && <p className="mt-0.5 text-xs text-[#6b7c73]">{stat.note}</p>}
              </Card>
            ))}
          </div>
          <p className="text-xs text-[#6b7c73]">
            Totals cover all issued invoices for this branch. Drafts and cancelled invoices are excluded.
          </p>
        </section>
      )}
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
          invoice={
            query.data?.invoices.find(
              (item) => item.id === paymentInvoice.id,
            ) ?? paymentInvoice
          }
          canCollect={canPay}
          onClose={() => setPaymentInvoice(null)}
        />
      )}
    </div>
  );
}
