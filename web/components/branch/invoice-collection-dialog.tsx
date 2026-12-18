"use client";

import Link from "next/link";
import { useState } from "react";
import { BranchDialog } from "./branch-dialog";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useInvoiceCollections } from "@/hooks/use-invoice-collections";
import { useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { getWorkspaceAccessState } from "@/lib/subscription-access";
import {
  financialValue,
  compareAmounts,
} from "@/features/workspace/branch-books";
import type { InvoiceCollectionItem } from "@/lib/api/workspace";
import type { WorkspaceInvoiceItem } from "@/lib/api/types";
import { Button, StatusBadge } from "@/components/ui/primitives";
import { InvoicePaymentEditor } from "./invoice-payment-editor";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";

function methodLabel(item: InvoiceCollectionItem) {
  if (item.payment_method !== "mixed" || !item.tenders?.length)
    return item.payment_method;
  return `Mixed · ${item.tenders.map((tender) => `${tender.payment_method} ${financialValue(tender.amount)}`).join(" + ")}`;
}

const columns: DataTableColumn<InvoiceCollectionItem>[] = [
  { accessorKey: "payment_date", header: "Date" },
  {
    accessorKey: "payment_method",
    header: "Method",
    cell: ({ row }) => methodLabel(row.original),
  },
  {
    accessorKey: "amount",
    header: "Amount",
    align: "right",
    cell: ({ row }) => financialValue(row.original.amount),
  },
  { accessorKey: "reference", header: "Reference" },
  {
    accessorKey: "journal_state",
    header: "Journal",
    cell: ({ row }) => (
      <Link
        className="text-emerald-800 underline"
        href={`/journals?search=${encodeURIComponent(row.original.journal_entry_id)}`}
      >
        <StatusBadge status={row.original.journal_state} />
      </Link>
    ),
  },
];

export function InvoiceCollectionDialog({
  invoice,
  canCollect,
  onClose,
}: {
  invoice: WorkspaceInvoiceItem;
  canCollect: boolean;
  onClose: () => void;
}) {
  const { accessToken, tenant } = useWorkspaceSession();
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [snapshot] = useState(invoice);
  const history = useInvoiceCollections(
    accessToken,
    tenant?.id,
    invoice.id,
    offset,
  );
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(
    subscription.data,
    subscription.error,
    subscription.isPending,
  );
  return (
    <BranchDialog
      open
      onClose={busy ? () => undefined : onClose}
      title={`Payments / ${invoice.invoice_number}`}
      subtitle={invoice.customer_name}
      maxWidthClassName="md:max-w-3xl"
    >
      <div className="space-y-6">
        <dl className="grid gap-4 border-b border-[#e4ebe7] pb-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-[#6b7d73]">Posted outstanding</dt>
            <dd className="mt-1 font-semibold tabular-nums">
              {financialValue(invoice.outstanding)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#6b7d73]">
              Receipts awaiting posting
            </dt>
            <dd className="mt-1 font-semibold tabular-nums">
              {financialValue(invoice.pending_amount ?? "0")}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#6b7d73]">
              Cheques awaiting clearance
            </dt>
            <dd className="mt-1 font-semibold tabular-nums">
              {financialValue(invoice.pending_cheque_amount ?? "0")}
            </dd>
          </div>
        </dl>
        {canCollect &&
          access.canWrite &&
          ["sent", "partial"].includes(snapshot.status) &&
          compareAmounts(
            snapshot.available_to_collect ?? snapshot.outstanding,
            "0",
          ) > 0 && (
            <InvoicePaymentEditor invoice={snapshot} onBusyChange={setBusy} />
          )}
        {!access.canWrite && (
          <p className="text-sm text-[#61756a]">
            Collections are read-only while workspace write access is
            unavailable.
          </p>
        )}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">Receipt history</h3>
          {history.isError ? (
            <div role="alert">
              <p>Could not load receipt history.</p>
              <Button onClick={() => history.refetch()}>Retry</Button>
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={history.data?.payments ?? []}
              loading={history.isPending}
              emptyTitle="No receipts recorded"
              emptyDescription="Money received appears here. Cheques are tracked in the cheque register."
              serverPagination={{
                total: history.data?.meta.total ?? 0,
                limit: 10,
                offset,
                onPageChange: setOffset,
              }}
            />
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            className="text-sm text-[#056b4b] underline"
            href={`/cheques?invoice_id=${encodeURIComponent(invoice.id)}`}
          >
            Cheque register
          </Link>
          <Button type="button" disabled={busy} onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </BranchDialog>
  );
}
