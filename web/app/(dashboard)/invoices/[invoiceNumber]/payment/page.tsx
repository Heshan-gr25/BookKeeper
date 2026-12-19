"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { InvoicePaymentEditor } from "@/components/branch/invoice-payment-editor";
import {
  Button,
  Card,
  LoadError,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { canEnterInvoices } from "@/features/workspace/invoice-access";
import { financialValue } from "@/features/workspace/branch-books";
import {
  useWorkspaceInvoices,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import { getWorkspaceAccessState } from "@/lib/subscription-access";

export default function InvoicePaymentPage() {
  const { invoiceNumber } = useParams<{ invoiceNumber: string }>();
  const { accessToken, user } = useWorkspaceSession();
  const query = useWorkspaceInvoices(accessToken, {
    limit: 200,
    offset: 0,
    search: invoiceNumber,
  });
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(
    subscription.data,
    subscription.error,
    subscription.isPending,
  );
  const invoice = query.data?.invoices.find(
    (item) => item.invoice_number === invoiceNumber,
  );
  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-8">
      <PageHeader
        kicker={null}
        title="Record payment"
        subtitle="Record money received or register a cheque against this invoice."
        backHref="/invoices"
        backLabel="Back to invoices"
      />
      {query.isPending ? (
        <p role="status">Loading invoice...</p>
      ) : query.isError ? (
        <LoadError resource="invoice" retry={() => void query.refetch()} />
      ) : !invoice ? (
        <Card role="alert">Invoice not found in this workspace.</Card>
      ) : (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#6b7d73]">{invoice.invoice_number}</p>
              <h2 className="mt-1 text-lg font-semibold text-[#16261e]">
                {invoice.customer_name}
              </h2>
              <div className="mt-2">
                <StatusBadge status={invoice.status} />
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#6b7d73]">Invoice total</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[#056b4b]">
                {financialValue(invoice.total_amount)}
              </p>
            </div>
          </Card>
          {subscription.isPending ? (
            <p role="status">Checking payment access...</p>
          ) : access.canWrite &&
            canEnterInvoices(user?.permissions) &&
            ["draft", "sent", "partial", "paid"].includes(invoice.status) ? (
            <Card>
              <InvoicePaymentEditor key={invoice.id} invoice={invoice} />
            </Card>
          ) : (
            <Card>
              <p className="text-sm text-[#5c6f64]">
                {!access.canWrite
                  ? "Payments are read-only for this workspace."
                  : "This invoice is not available for collection."}
              </p>
              <Link
                className="mt-3 inline-block text-sm text-[#056b4b] underline"
                href={`/cheques?invoice_id=${encodeURIComponent(invoice.id)}`}
              >
                Review cheques
              </Link>
            </Card>
          )}
          <p className="text-xs leading-relaxed text-[#6b7d73]">
            The invoice is saved. You can leave this page and continue from the
            Invoices list.
          </p>
        </>
      )}
      <Link href="/invoices">
        <Button>Back to invoices</Button>
      </Link>
    </div>
  );
}
