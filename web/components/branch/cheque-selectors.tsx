"use client";
import { useEffect, useState } from "react";
import {
  useWorkspaceInvoices,
  useWorkspaceAccounts,
} from "@/hooks/use-workspace-queries";
import { Button, Input, LoadError } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { financialValue } from "@/features/workspace/branch-books";
import Link from "next/link";
export function ChequeRecordSelector({
  kind,
  token,
  value,
  onChange,
  invoiceID = "",
  selectedLabel = "",
  onAvailabilityChange,
}: {
  kind: "invoice" | "bank";
  token: string | null;
  value: string;
  onChange: (value: string) => void;
  invoiceID?: string;
  selectedLabel?: string;
  onAvailabilityChange?: (amount: string | undefined) => void;
}) {
  const [search, setSearch] = useState(""),
    [settled, setSettled] = useState(""),
    [offset, setOffset] = useState(0),
    [picked, setPicked] = useState<{ value: string; label: string } | null>(
      null,
    );
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(search.trim());
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  const invoices = useWorkspaceInvoices(kind === "invoice" ? token : null, {
    limit: 25,
    offset,
    search: settled || undefined,
    invoice_id: invoiceID || undefined,
    collectible: true,
  });
  const banks = useWorkspaceAccounts(kind === "bank" ? token : null, {
    limit: 25,
    offset,
    search: settled || undefined,
    status: "active",
    purpose: "bank",
  });
  const selectedInvoice = useWorkspaceInvoices(
    kind === "invoice" && value ? token : null,
    {
      limit: 1,
      offset: 0,
      invoice_id: value || undefined,
      collectible: true,
    },
  );
  const query = kind === "invoice" ? invoices : banks;
  useEffect(() => {
    if (kind !== "invoice" || !onAvailabilityChange) return;
    const invoice = !selectedInvoice.isError
      ? selectedInvoice.data?.invoices.find((item) => item.id === value)
      : undefined;
    onAvailabilityChange(
      invoice
        ? (invoice.available_to_collect ?? invoice.outstanding)
        : undefined,
    );
  }, [
    kind,
    value,
    selectedInvoice.data,
    selectedInvoice.isError,
    onAvailabilityChange,
  ]);
  const options =
    kind === "invoice"
      ? (invoices.data?.invoices ?? []).map((i) => ({
          value: i.id,
          label: `${i.invoice_number} - ${i.customer_name}`,
          description: `${financialValue(i.available_to_collect ?? i.outstanding)} available to collect`,
        }))
      : (banks.data?.accounts ?? [])
          .filter((a) => a.type === "asset")
          .map((a) => ({ value: a.id, label: `${a.code} - ${a.name}` }));
  if (value && !options.some((option) => option.value === value)) {
    const invoice = selectedInvoice.data?.invoices.find(
      (item) => item.id === value,
    );
    const previous = invoice
      ? { value, label: `${invoice.invoice_number} - ${invoice.customer_name}` }
      : picked?.value === value
        ? picked
        : selectedLabel
          ? { value, label: selectedLabel }
          : null;
    if (previous) options.unshift(previous);
  }
  const meta =
    kind === "invoice" ? invoices.data?.pagination : banks.data?.pagination;
  return (
    <div className="min-w-0 space-y-2 [&_input]:min-h-11 [&_.bk-select-trigger]:min-h-11 [&_.bk-select-menu]:w-full! [&_.bk-select-menu]:min-w-full! [&_.bk-select-menu]:max-h-48! [&_.bk-select-value]:whitespace-normal! [&_.bk-select-option-label]:whitespace-normal!">
      {kind === "invoice" && (
        <p className="text-xs font-semibold text-[#4a5c53]">Invoice</p>
      )}
      {!invoiceID && (
        <Input
          aria-label={
            kind === "invoice" ? "Find invoice" : "Find receiving bank account"
          }
          placeholder={
            kind === "invoice"
              ? "Search issued invoice or customer"
              : "Search bank account name or code"
          }
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      {query.isError ? (
        <LoadError
          resource={kind === "invoice" ? "invoices" : "bank accounts"}
          retry={() => void query.refetch()}
        />
      ) : (
        <CustomSelect
          variant="form"
          ariaLabel={kind === "invoice" ? "Invoice" : "Receiving bank account"}
          value={value}
          onChange={(next) => {
            setPicked(options.find((option) => option.value === next) ?? null);
            onChange(next);
          }}
          disabled={query.isPending || options.length === 0}
          placeholder={
            query.isPending
              ? "Loading..."
              : options.length === 0
                ? "No available options"
                : `Choose ${kind === "invoice" ? "an issued invoice" : "a receiving bank account"}`
          }
          options={options}
        />
      )}
      {!query.isPending && !query.isError && options.length === 0 && (
        <div
          role="status"
          className="space-y-2 rounded-lg border border-dashed border-[#d7e2dc] bg-[#f7faf8] p-3 text-sm leading-6"
        >
          <p>
            {kind === "invoice"
              ? "No issued invoices with an available balance were found in this branch. Draft, paid and fully reserved invoices cannot receive another cheque."
              : "No active bank asset accounts found. Add a bank account in account setup before depositing."}
          </p>
          {search && (
            <Button type="button" size="sm" onClick={() => setSearch("")}>
              Clear search
            </Button>
          )}
          {kind === "invoice" && (
            <Link
              href="/invoices"
              className="block font-semibold text-[#056b4b] underline"
            >
              Review invoices
            </Link>
          )}
        </div>
      )}
      {kind === "invoice" && value && selectedInvoice.isError && (
        <LoadError
          resource="selected invoice balance"
          retry={() => void selectedInvoice.refetch()}
        />
      )}
      {kind === "invoice" &&
        value &&
        selectedInvoice.isSuccess &&
        selectedInvoice.data.invoices.length === 0 && (
          <p role="alert" className="text-sm text-amber-800">
            The selected invoice is no longer available for collection. Choose
            another invoice or review its pending payments and cheques.
          </p>
        )}
      {meta && (offset > 0 || meta.has_more) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4ebe7] pt-2">
          <Button
            type="button"
            size="sm"
            disabled={offset === 0 || query.isPending}
            onClick={() => setOffset(Math.max(0, offset - 25))}
          >
            Previous
          </Button>
          <span className="text-xs tabular-nums">
            Page {Math.floor(offset / 25) + 1}
          </span>
          <Button
            type="button"
            size="sm"
            disabled={!meta.has_more || query.isPending}
            onClick={() => setOffset(offset + 25)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
