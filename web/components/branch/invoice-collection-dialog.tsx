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
import { financialValue, compareAmounts, centsAdd, centsCompare, centsToDecimal, decimalToCents } from "@/features/workspace/branch-books";
import type { InvoiceCollectionItem, InvoiceCollectionPayload, InvoiceCollectionResult } from "@/lib/api/workspace";
import type { WorkspaceInvoiceItem } from "@/lib/api/types";
import { Button, Input, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";

const methodOptions = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "card", label: "Card" },
];

function methodLabel(item: InvoiceCollectionItem) {
  if (item.payment_method !== "mixed" || !item.tenders?.length) return item.payment_method;
  return `Mixed · ${item.tenders.map((tender) => `${tender.payment_method} ${financialValue(tender.amount)}`).join(" + ")}`;
}

const columns: DataTableColumn<InvoiceCollectionItem>[] = [
  { accessorKey: "payment_date", header: "Date" },
  { accessorKey: "payment_method", header: "Method", cell: ({ row }) => methodLabel(row.original) },
  { accessorKey: "amount", header: "Amount", align: "right", cell: ({ row }) => financialValue(row.original.amount) },
  { accessorKey: "reference", header: "Reference" },
  { accessorKey: "journal_state", header: "Journal", cell: ({ row }) => <Link className="text-emerald-800 underline" href={`/journals?search=${encodeURIComponent(row.original.journal_entry_id)}`}><StatusBadge status={row.original.journal_state} /></Link> },
];

type TenderDraft = {
  key: number;
  payment_method: "cash" | "bank_transfer" | "card";
  amount: string;
  reference: string;
};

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
  const [splitMode, setSplitMode] = useState(false);
  const [tenders, setTenders] = useState<TenderDraft[]>([
    { key: 0, payment_method: "cash", amount: "", reference: "" },
    { key: 1, payment_method: "bank_transfer", amount: "", reference: "" },
  ]);
  const [cardNetwork, setCardNetwork] = useState("Visa");
  const [cardLast4, setCardLast4] = useState("");
  const [cardAuthCode, setCardAuthCode] = useState("");
  const tenderKey = useRef(2);
  const requestID = useRef<string | null>(null);
  const submitting = useRef(false);
  const history = useInvoiceCollections(accessToken, tenant?.id, invoice.id, offset);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const available = invoice.available_to_collect ?? invoice.outstanding;
  const { register, watch, setValue, handleSubmit, formState: { errors }, setError: setFieldError } = useForm<InvoiceCollectionPayload>({ defaultValues: {
    amount: available, payment_date: colomboBusinessDate(), payment_method: "cash", reference: "", notes: "",
  } });
  const cardSummary = `Card · ${cardNetwork}${cardLast4.trim() ? ` •••• ${cardLast4.trim()}` : ""}${cardAuthCode.trim() ? ` · Auth ${cardAuthCode.trim()}` : ""}`;
  const tenderReference = (tender: TenderDraft) => (tender.payment_method === "card" ? [cardSummary, tender.reference.trim()].filter(Boolean).join(" · ") : tender.reference.trim());
  const tenderTotalCents = tenders.reduce((total, tender) => centsAdd(total, decimalToCents(tender.amount)), "0");
  const tendersMatchAmount = centsCompare(tenderTotalCents, decimalToCents(watch("amount"))) === 0 && tenderTotalCents !== "0";
  const hasCardTender = tenders.some((tender) => tender.payment_method === "card");
  const updateTender = (index: number, patch: Partial<TenderDraft>) => setTenders((current) => current.map((tender, i) => (i === index ? { ...tender, ...patch } : tender)));
  const addTender = () => setTenders((current) => (current.length >= 5 ? current : [...current, { key: tenderKey.current++, payment_method: "cash", amount: "", reference: "" }]));
  const removeTender = (index: number) => setTenders((current) => (current.length <= 2 ? current : current.filter((_, i) => i !== index)));
  const submit = handleSubmit(async (values) => {
    if (submitting.current) return;
    setError("");
    const composedTenders = splitMode
      ? tenders.map((tender) => ({ payment_method: tender.payment_method, amount: tender.amount.trim(), reference: tenderReference(tender) }))
      : undefined;
    const parsed = invoiceCollectionSchema.safeParse(splitMode ? { ...values, payment_method: undefined, tenders: composedTenders } : values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) setFieldError(issue.path[0] as keyof InvoiceCollectionPayload, { message: issue.message });
      return;
    }
    if (compareAmounts(parsed.data.amount, available) > 0) { setFieldError("amount", { message: "Amount exceeds the balance available after pending receipts" }); return; }
    const reference = splitMode ? parsed.data.reference : parsed.data.payment_method === "card" ? [cardSummary, parsed.data.reference.trim()].filter(Boolean).join(" · ") : parsed.data.reference;
    if (!splitMode && reference.length > 100) { setFieldError("reference", { message: "Reference is too long once the card details are added" }); return; }
    submitting.current = true;
    requestID.current ??= crypto.randomUUID();
    const payload: InvoiceCollectionPayload = splitMode
      ? { ...parsed.data, payment_method: undefined, tenders: composedTenders, reference, request_id: requestID.current }
      : { ...parsed.data, reference, request_id: requestID.current };
    try { setSaved(await onSubmit(payload)); } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not submit collection"); } finally { submitting.current = false; }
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
            <Button type="button" variant={splitMode ? "primary" : "secondary"} onClick={() => setSplitMode((current) => !current)}>
              {splitMode ? "Use a single payment method" : "Split payment across methods"}
            </Button>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm" htmlFor="collection-amount">Amount (LKR)<Input id="collection-amount" inputMode="decimal" {...register("amount")} /></label>
              <label className="space-y-1 text-sm" htmlFor="collection-date">Payment date<Input id="collection-date" type="date" max={colomboBusinessDate()} {...register("payment_date")} /></label>
              {!splitMode && <div className="space-y-1 text-sm"><span>Payment method</span><CustomSelect ariaLabel="Payment method" variant="form" value={watch("payment_method") ?? "cash"} onChange={(value) => setValue("payment_method", value as InvoiceCollectionPayload["payment_method"])} options={methodOptions} /></div>}
              <label className="space-y-1 text-sm" htmlFor="collection-reference">Bank / receipt reference<Input id="collection-reference" {...register("reference")} /></label>
            </div>
            {splitMode && (
              <div className="space-y-3 rounded-lg border border-[#e3ebe6] p-3">
                {tenders.map((tender, index) => (
                  <div key={tender.key} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]">
                    <div className="space-y-1 text-sm"><span>Tender {index + 1} method</span><CustomSelect ariaLabel={`Tender ${index + 1} method`} variant="form" value={tender.payment_method} onChange={(value) => updateTender(index, { payment_method: value as TenderDraft["payment_method"] })} options={methodOptions} /></div>
                    <label className="space-y-1 text-sm" htmlFor={`tender-amount-${tender.key}`}>Tender amount<Input id={`tender-amount-${tender.key}`} inputMode="decimal" value={tender.amount} onChange={(event) => updateTender(index, { amount: event.target.value })} /></label>
                    <label className="space-y-1 text-sm" htmlFor={`tender-reference-${tender.key}`}>Reference<Input id={`tender-reference-${tender.key}`} value={tender.reference} onChange={(event) => updateTender(index, { reference: event.target.value })} /></label>
                    <Button type="button" variant="secondary" disabled={tenders.length <= 2} onClick={() => removeTender(index)}>Remove</Button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button type="button" variant="secondary" disabled={tenders.length >= 5} onClick={addTender}>Add tender</Button>
                  <p className={`text-sm ${tendersMatchAmount ? "text-emerald-800" : "text-red-700"}`}>Tenders total {financialValue(centsToDecimal(tenderTotalCents))} · collection {financialValue(watch("amount"))}</p>
                </div>
              </div>
            )}
            {(watch("payment_method") === "card" || (splitMode && hasCardTender)) && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 text-sm"><span>Card network</span><CustomSelect ariaLabel="Card network" variant="form" value={cardNetwork} onChange={setCardNetwork} options={[{ value: "Visa", label: "Visa" }, { value: "Mastercard", label: "Mastercard" }, { value: "Amex", label: "American Express" }, { value: "Debit", label: "Local Debit" }]} /></div>
                <label className="space-y-1 text-sm" htmlFor="collection-card-last4">Last 4 digits<Input id="collection-card-last4" inputMode="numeric" maxLength={4} className="font-mono" value={cardLast4} onChange={(event) => setCardLast4(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4242" /></label>
                <label className="space-y-1 text-sm" htmlFor="collection-card-auth">POS / approval code<Input id="collection-card-auth" className="font-mono" value={cardAuthCode} onChange={(event) => setCardAuthCode(event.target.value)} placeholder="e.g. AUTH-8821" /></label>
              </div>
            )}
            <label className="block space-y-1 text-sm" htmlFor="collection-notes">Notes (optional)<Input id="collection-notes" {...register("notes")} /></label>
            {Object.entries(errors).map(([field, detail]) => <p role="alert" className="text-xs text-red-700" key={field}>{detail.message}</p>)}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <Button type="submit" variant="primary" disabled={pending || (splitMode && !tendersMatchAmount)}>{pending ? "Submitting…" : "Submit receipt"}</Button>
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
