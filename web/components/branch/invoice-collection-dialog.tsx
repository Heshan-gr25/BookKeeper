"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { BranchDialog } from "./branch-dialog";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useInvoiceCollections } from "@/hooks/use-invoice-collections";
import { useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { getWorkspaceAccessState } from "@/lib/subscription-access";
import { invoiceCollectionSchema } from "@/lib/validation/schemas";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { financialValue, compareAmounts } from "@/features/workspace/branch-books";
import type { InvoiceCollectionItem, InvoiceCollectionPayload, InvoiceCollectionResult } from "@/lib/api/workspace";
import type { WorkspaceInvoiceItem } from "@/lib/api/types";
import { Button, Input, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";

const columns: DataTableColumn<InvoiceCollectionItem>[] = [
  { accessorKey: "payment_date", header: "Date" },
  { accessorKey: "payment_method", header: "Method" },
  { accessorKey: "amount", header: "Amount", align: "right", cell: ({ row }) => financialValue(row.original.amount) },
  { accessorKey: "reference", header: "Reference" },
  { accessorKey: "journal_state", header: "Journal", cell: ({ row }) => <Link className="text-emerald-800 underline" href={`/journals?search=${encodeURIComponent(row.original.journal_entry_id)}`}><StatusBadge status={row.original.journal_state} /></Link> },
];

export function InvoiceCollectionDialog({ invoice, pending, canCollect, onClose, onSubmit }: {
  invoice: WorkspaceInvoiceItem;
  pending: boolean;
  canCollect: boolean;
  onClose: () => void;
  onSubmit: (payload: InvoiceCollectionPayload) => Promise<InvoiceCollectionResult>;
}) {
  const { accessToken, tenant } = useWorkspaceSession();
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<InvoiceCollectionResult | null>(null);
  const [cardNetwork, setCardNetwork] = useState("Visa");
  const [cardLast4, setCardLast4] = useState("");
  const [cardAuthCode, setCardAuthCode] = useState("");
  const requestID = useRef<string | null>(null);
  const submitting = useRef(false);
  const history = useInvoiceCollections(accessToken, tenant?.id, invoice.id, offset);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const available = invoice.available_to_collect ?? invoice.outstanding;
  const { register, watch, setValue, handleSubmit, formState: { errors }, setError: setFieldError } = useForm<InvoiceCollectionPayload>({ defaultValues: {
    amount: available, payment_date: colomboBusinessDate(), payment_method: "cash", reference: "", notes: "",
  } });
  const submit = handleSubmit(async (values) => {
    if (submitting.current) return;
    setError("");
    const parsed = invoiceCollectionSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) setFieldError(issue.path[0] as keyof InvoiceCollectionPayload, { message: issue.message });
      return;
    }
    if (compareAmounts(parsed.data.amount, available) > 0) { setFieldError("amount", { message: "Amount exceeds the balance available after pending receipts" }); return; }
    const cardSummary = `Card · ${cardNetwork}${cardLast4.trim() ? ` •••• ${cardLast4.trim()}` : ""}${cardAuthCode.trim() ? ` · Auth ${cardAuthCode.trim()}` : ""}`;
    const reference = parsed.data.payment_method === "card" ? [cardSummary, parsed.data.reference.trim()].filter(Boolean).join(" · ") : parsed.data.reference;
    if (reference.length > 100) { setFieldError("reference", { message: "Reference is too long once the card details are added" }); return; }
    submitting.current = true;
    requestID.current ??= crypto.randomUUID();
    try { setSaved(await onSubmit({ ...parsed.data, reference, request_id: requestID.current })); } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not submit collection"); } finally { submitting.current = false; }
  });
  return (
    <BranchDialog open onClose={pending ? () => undefined : onClose} title={`Payments · ${invoice.invoice_number}`} subtitle="Collect against this invoice. Recording a separate sale would duplicate the sale." maxWidthClassName="md:max-w-3xl">
      <div className="space-y-5">
        <p className="text-sm text-[#61756a]">Customer cheque? <Link className="font-medium text-emerald-800 underline" href={`/cheques?invoice_id=${encodeURIComponent(invoice.id)}`}>Open cheque register</Link>. Cheques remain receivable until clearance posts.</p>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div><dt>Posted outstanding</dt><dd className="font-semibold">{financialValue(invoice.outstanding)}</dd></div>
          <div><dt>Pending collections</dt><dd className="font-semibold">{financialValue(invoice.pending_amount ?? "0")}</dd></div>
          <div><dt>Available to collect</dt><dd className="font-semibold">{financialValue(available)}</dd></div>
        </dl>
        {saved ? <div role="status" className="space-y-2 text-sm text-emerald-800"><p>Receipt submitted as {saved.journal_state.replaceAll("_", " ")}. The invoice becomes paid or partially paid when the receipt is posted.</p><Link className="underline" href={`/journals?search=${encodeURIComponent(saved.journal_entry_id)}`}>Open receipt journal</Link></div> : canCollect && access.canWrite && ["sent", "partial"].includes(invoice.status) && compareAmounts(available, "0") > 0 && (
          <form onSubmit={submit} className="space-y-3">
            <p className="text-xs text-[#61756a]">Enter only the money received. Full and partial collections are supported; pending receipts reserve the invoice balance until posted or cancelled.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm" htmlFor="collection-amount">Amount (LKR)<Input id="collection-amount" inputMode="decimal" {...register("amount")} /></label>
              <label className="space-y-1 text-sm" htmlFor="collection-date">Payment date<Input id="collection-date" type="date" max={colomboBusinessDate()} {...register("payment_date")} /></label>
              <div className="space-y-1 text-sm"><span>Payment method</span><CustomSelect ariaLabel="Payment method" variant="form" value={watch("payment_method")} onChange={(value) => setValue("payment_method", value as InvoiceCollectionPayload["payment_method"])} options={[{ value: "cash", label: "Cash" }, { value: "bank_transfer", label: "Bank transfer" }, { value: "card", label: "Card" }]} /></div>
              <label className="space-y-1 text-sm" htmlFor="collection-reference">Bank / receipt reference<Input id="collection-reference" {...register("reference")} /></label>
            </div>
            {watch("payment_method") === "card" && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 text-sm"><span>Card network</span><CustomSelect ariaLabel="Card network" variant="form" value={cardNetwork} onChange={setCardNetwork} options={[{ value: "Visa", label: "Visa" }, { value: "Mastercard", label: "Mastercard" }, { value: "Amex", label: "American Express" }, { value: "Debit", label: "Local Debit" }]} /></div>
                <label className="space-y-1 text-sm" htmlFor="collection-card-last4">Last 4 digits<Input id="collection-card-last4" inputMode="numeric" maxLength={4} className="font-mono" value={cardLast4} onChange={(event) => setCardLast4(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4242" /></label>
                <label className="space-y-1 text-sm" htmlFor="collection-card-auth">POS / approval code<Input id="collection-card-auth" className="font-mono" value={cardAuthCode} onChange={(event) => setCardAuthCode(event.target.value)} placeholder="e.g. AUTH-8821" /></label>
              </div>
            )}
            <label className="block space-y-1 text-sm" htmlFor="collection-notes">Notes (optional)<Input id="collection-notes" {...register("notes")} /></label>
            {Object.entries(errors).map(([field, detail]) => <p role="alert" className="text-xs text-red-700" key={field}>{detail.message}</p>)}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Submitting…" : "Submit receipt"}</Button>
          </form>
        )}
        {!access.canWrite && <p className="text-sm text-[#61756a]">Collections are read-only while workspace write access is unavailable.</p>}
        <div className="space-y-2"><h3 className="text-sm font-semibold">Collection history</h3>
          {history.isError ? <div role="alert"><p>Could not load receipt history.</p><Button onClick={() => history.refetch()}>Retry</Button></div> : <DataTable columns={columns} data={history.data?.payments ?? []} loading={history.isPending} emptyTitle="No receipts recorded" emptyDescription="Receipts linked to this invoice will appear here." serverPagination={{ total: history.data?.meta.total ?? 0, limit: 10, offset, onPageChange: setOffset }} />}
        </div>
        <div className="flex justify-end"><Button type="button" disabled={pending} onClick={onClose}>Done</Button></div>
      </div>
    </BranchDialog>
  );
}
