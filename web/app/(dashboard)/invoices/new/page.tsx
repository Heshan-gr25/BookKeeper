"use client";

import { colomboBusinessDate } from "@/lib/cash-opening";
import { canEnterInvoices } from "@/features/workspace/invoice-access";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Plus, Receipt, Trash2, Users } from "lucide-react";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SetupRequiredCard } from "@/components/branch/setup-card";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { getNextDocumentNumber } from "@/lib/api/workspace";
import {
  useCreateWorkspaceInvoiceMutation,
  useWorkspaceCustomers,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import {
  centsToDecimal,
  computeInvoiceTotalsCents,
  financialValue,
  normalizePaymentAmount,
  taxPercentDecimal,
  centsAdd,
} from "@/features/workspace/branch-books";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";

type DraftInvoiceLine = {
  key: number;
  description: string;
  quantity: string;
  unit_price: string;
  tax_rate: string;
  discount_percent: string;
};

type InvoiceTerm = "cash" | "credit";

const PAYMENT_TERMS: ReadonlyArray<{
  value: InvoiceTerm;
  label: string;
  helper: string;
}> = [
  {
    value: "credit",
    label: "Credit — pay later",
    helper:
      "The customer pays after a credit period. Choose a due date below.",
  },
  {
    value: "cash",
    label: "Cash — due now",
    helper: "Payment is due on the issue date, so the due date is locked to today.",
  },
];

export default function NewInvoicePage() {
  const router = useRouter();
  const { accessToken, user, tenant } = useWorkspaceSession();
  const canWrite = canEnterInvoices(user?.permissions);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(
    subscription.data,
    subscription.error,
    subscription.isPending,
  );

  const [invoiceType, setInvoiceType] = useState<InvoiceTerm>("credit");
  const [customerId, setCustomerId] = useState("");
  const [issuedAt] = useState(() => new Date());
  const todayIso = colomboBusinessDate(issuedAt);
  const formattedIssuedAt = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(issuedAt);
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return colomboBusinessDate(d);
  });
  const setDueDays = (days: number) => {
    const d = new Date(issuedAt);
    d.setDate(d.getDate() + days);
    setDueDate(colomboBusinessDate(d));
  };
  const sequence = useRef(1);
  const [lines, setLines] = useState<DraftInvoiceLine[]>([
    { key: 0, description: "", quantity: "1", unit_price: "", tax_rate: "0", discount_percent: "0" },
  ]);
  const [invoiceDiscountPercent, setInvoiceDiscountPercent] = useState("0");
  const [error, setError] = useState<string | null>(null);

  const customersQuery = useWorkspaceCustomers(accessToken, {
    limit: 200,
    offset: 0,
  });
  const createMutation = useCreateWorkspaceInvoiceMutation(accessToken);
  const nextInvoiceQuery = useQuery({
    queryKey: ["workspace", "next-sequence", "invoice"],
    queryFn: () => getNextDocumentNumber(accessToken!, "invoice"),
    enabled: Boolean(accessToken),
  });

  const activeCustomers = (customersQuery.data?.customers ?? []).filter(
    (c) => c.is_active,
  );
  const selectedCustomer = activeCustomers.find((c) => c.id === customerId);
  const activeTerm =
    PAYMENT_TERMS.find((term) => term.value === invoiceType) ?? PAYMENT_TERMS[0];

  const totals = computeInvoiceTotalsCents(
    lines.map((line) => ({
      quantity: line.quantity,
      unit_price: line.unit_price,
      tax_rate: line.tax_rate,
      discount_percent: line.discount_percent,
    })),
    invoiceDiscountPercent,
  );

  if (subscription.isPending) {
    return (
      <div className="mx-auto min-w-0 max-w-5xl">
        <PageHeader
          title="New invoice"
          subtitle="Checking workspace access."
          backHref="/invoices"
          backLabel="Back to Invoices"
        />
        <p role="status">Checking workspace access…</p>
      </div>
    );
  }
  if (!access.canWrite || !canWrite) {
    return (
      <div className="mx-auto min-w-0 max-w-5xl space-y-5">
        <PageHeader
          title="New invoice"
          subtitle="This action is not available for the current account."
          backHref="/invoices"
          backLabel="Back to Invoices"
        />
        <Card role="alert">
          {getWorkspaceAccessMessage(access) ||
            "You do not have permission to create invoices."}
        </Card>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createMutation.isPending) return;
    setError(null);
    if (!customerId) {
      setError("Select a customer for this invoice.");
      return;
    }
    const normalizedLines = lines.map((line) => ({
      ...line,
      unitPrice: normalizePaymentAmount(line.unit_price),
      taxRate: taxPercentDecimal(line.tax_rate),
    }));
    if (
      normalizedLines.some(
        (line) =>
          !line.description.trim() ||
          !/^\d+$/.test(line.quantity) ||
          Number(line.quantity) < 1 ||
          !line.unitPrice ||
          line.taxRate === null,
      )
    ) {
      setError(
        "Check each line: description, quantity, unit price and tax rate are required.",
      );
      return;
    }
    const invoiceDiscount = Number(invoiceDiscountPercent);
    if (
      invoiceDiscountPercent.trim() === "" ||
      Number.isNaN(invoiceDiscount) ||
      invoiceDiscount < 0 ||
      invoiceDiscount > 100
    ) {
      setError("Invoice discount % must be a number between 0 and 100.");
      return;
    }
    if (
      normalizedLines.some((line) => {
        const lineDiscount = Number(line.discount_percent);
        return (
          line.discount_percent.trim() === "" ||
          Number.isNaN(lineDiscount) ||
          lineDiscount < 0 ||
          lineDiscount > 100
        );
      })
    ) {
      setError("Each line discount % must be a number between 0 and 100.");
      return;
    }
    try {
      await createMutation.mutateAsync({
        customer_id: customerId,
        invoice_type: invoiceType,
        invoice_number: "",
        invoice_date: todayIso,
        due_date: invoiceType === "cash" ? todayIso : dueDate,
        discount_percent: invoiceDiscountPercent,
        lines: normalizedLines.map((l) => ({
          description: l.description.trim(),
          quantity: l.quantity,
          unit_price: l.unitPrice!,
          tax_rate: l.taxRate!,
          discount_percent: l.discount_percent || "0",
        })),
      });
      router.push("/invoices");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create invoice.",
      );
    }
  };

  return (
    <div className="@container/invoice mx-auto min-w-0 max-w-5xl [overflow-wrap:anywhere] [&_input]:min-h-11 [&_input]:min-w-0 [&_input]:scroll-mb-24 [&_.bk-select-trigger]:min-h-11! [&_.bk-select-menu]:min-w-full! [&_.bk-select-menu]:w-full! [&_.bk-select-option-label]:whitespace-normal! space-y-5 pb-24 md:pb-8">
      <PageHeader
        title="New invoice"
        subtitle="Choose the customer, set the payment terms, then add the items you are billing. Invoice number and issued time are assigned and locked by the server."
        backHref="/invoices"
        backLabel="Back to Invoices"
      />

      {error && (
        <Card
          role="alert"
          className="border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]"
        >
          {error}
        </Card>
      )}

      {!customersQuery.isPending &&
      !customersQuery.isError &&
      activeCustomers.length === 0 ? (
        <SetupRequiredCard
          icon={Users}
          title="Add a customer first"
          description="Invoices must be linked to an active customer. Create your first customer profile to start issuing invoices."
          primaryHref="/customers"
          primaryLabel="Open Customers"
          secondaryLabel="Back to Invoices"
          onSecondary={() => router.push("/invoices")}
        />
      ) : (
      <form onSubmit={handleSubmit} className="space-y-5">
        <Card className="space-y-5">
          <div>
            <h2 className="text-sm font-bold text-[#16261e]">Invoice details</h2>
            <p className="mt-1 text-xs text-[#6b7d73]">
              Issued by{" "}
              <span className="font-semibold text-[#4a5c53]">
                {tenant?.name ?? "this branch"}
              </span>
              . This invoice is billed to the customer below.
            </p>
          </div>

          <div className="grid gap-6 @3xl/invoice:grid-cols-2">
            <section className="space-y-3">
              <h3 className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#5c6f64]">
                Bill to
              </h3>
              <div>
                <label
                  className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
                  htmlFor="customerId"
                >
                  Customer *
                </label>
                <CustomSelect
                  ariaLabel="Customer"
                  variant="form"
                  value={customerId}
                  onChange={setCustomerId}
                  options={[
                    { value: "", label: "Select customer..." },
                    ...activeCustomers.map((c) => ({
                      value: c.id,
                      label: `${c.code} · ${c.name}`,
                    })),
                  ]}
                />
              </div>
              {selectedCustomer ? (
                <dl className="space-y-1.5 rounded-xl border border-[#e8efeb] bg-[#fafcfb] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#6b7d73]">Code</dt>
                    <dd className="font-mono font-semibold text-[#16261e]">
                      {selectedCustomer.code}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#6b7d73]">Email</dt>
                    <dd className="min-w-0 truncate text-right font-medium text-[#16261e]">
                      {selectedCustomer.email || "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#6b7d73]">Phone</dt>
                    <dd className="text-right font-medium text-[#16261e]">
                      {selectedCustomer.phone || "—"}
                    </dd>
                  </div>
                  {selectedCustomer.credit_limit ? (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-[#6b7d73]">Credit limit</dt>
                      <dd className="font-mono font-semibold text-[#16261e]">
                        {financialValue(selectedCustomer.credit_limit)}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              ) : (
                <p className="rounded-xl border border-dashed border-[#dce5e0] bg-[#fbfcfb] px-3.5 py-3 text-xs text-[#6b7d73]">
                  Select the customer this invoice is billed to.
                </p>
              )}
              {customersQuery.isError && (
                <div role="alert" className="text-sm">
                  Could not load customers.{" "}
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void customersQuery.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              )}
            </section>

            <section className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Invoice #
                  </span>
                  <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-[#e3ece7] bg-[#f5f8f6] px-3.5 text-xs text-[#4a5c53]">
                    <span className="font-mono font-semibold text-[#16261e]">
                      {nextInvoiceQuery.data?.next_number ?? "Loading..."}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-[#056b4b] shadow-xs">
                      <Lock className="h-3 w-3" />
                      Auto
                    </span>
                  </div>
                </div>
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Issued
                  </span>
                  <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-[#e3ece7] bg-[#f5f8f6] px-3.5 text-xs text-[#4a5c53]">
                    <span className="font-mono font-semibold text-[#16261e]">
                      {formattedIssuedAt}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-[#5c6f64] shadow-xs">
                      <Lock className="h-3 w-3" />
                      Locked
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Payment terms
                </span>
                <div
                  className="flex w-full rounded-xl border border-[#dce5e0] bg-[#f5f8f6] p-0.5"
                  role="radiogroup"
                  aria-label="Payment terms"
                >
                  {PAYMENT_TERMS.map((term) => {
                    const active = term.value === invoiceType;
                    return (
                      <button
                        key={term.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setInvoiceType(term.value)}
                        className={`flex-1 rounded-[10px] px-3 py-2 text-xs font-semibold transition-colors ${
                          active
                            ? "bg-white text-[#056b4b] shadow-xs"
                            : "text-[#5c6f64] hover:text-[#16261e]"
                        }`}
                      >
                        {term.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-xs text-[#6b7d73]">{activeTerm.helper}</p>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label
                    className="text-xs font-semibold text-[#4a5c53]"
                    htmlFor="dueDate"
                  >
                    Due date *
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        [0, "Today"],
                        [15, "Net 15"],
                        [30, "Net 30"],
                        [60, "Net 60"],
                      ] as const
                    ).map(([days, label]) => (
                      <button
                        key={days}
                        type="button"
                        disabled={invoiceType === "cash"}
                        onClick={() => setDueDays(days)}
                        className="rounded-md border border-[#d6e2dc] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#4a5c53] transition-colors hover:border-[#07865e] hover:text-[#056b4b] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <Input
                  id="dueDate"
                  type="date"
                  required
                  min={todayIso}
                  disabled={invoiceType === "cash"}
                  value={invoiceType === "cash" ? todayIso : dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
                <p className="mt-1.5 text-xs text-[#6b7d73]">
                  {invoiceType === "cash"
                    ? "Cash invoices fall due on the issue date."
                    : "Send the draft to the customer, then record the amount actually collected from the Invoices list."}
                </p>
              </div>
            </section>
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#16261e]">
                Line items · {lines.length}
              </h2>
              <p className="text-xs text-[#6b7d73]">
                Add products or services billed on this invoice.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const key = sequence.current++;
                setLines((prev) => [
                  ...prev,
                  {
                    key,
                    description: "",
                    quantity: "1",
                    unit_price: "",
                    tax_rate: "0",
                    discount_percent: "0",
                  },
                ]);
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add line
            </Button>
          </div>

          {/* Desktop header */}
          <div className="hidden grid-cols-12 gap-3 border-b border-[#e8efeb] pb-2 text-[11px] font-semibold uppercase tracking-wide text-[#7c8982] @4xl/invoice:grid">
            <div className="col-span-4">Item / Service</div>
            <div className="col-span-2">Qty</div>
            <div className="col-span-2">Unit price (LKR)</div>
            <div className="col-span-2">Tax (%)</div>
            <div className="col-span-1">Disc %</div>
            <div className="col-span-1 text-right">Remove</div>
          </div>

          <div className="space-y-3">
            {lines.map((line, idx) => (
              <div
                key={line.key}
                role="group"
                aria-label={`Invoice line ${idx + 1}`}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[#e8efeb] bg-[#fafcfb] p-3 @4xl/invoice:grid-cols-12 @4xl/invoice:items-center @4xl/invoice:border-0 @4xl/invoice:bg-transparent @4xl/invoice:p-0"
              >
                <strong className="@4xl/invoice:hidden text-xs">
                  Line {idx + 1}
                </strong>
                <div className="@4xl/invoice:col-span-4">
                  <label
                    className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/invoice:hidden"
                    htmlFor={`description-${line.key}`}
                  >
                    Item or service *
                  </label>
                  <Input
                    id={`description-${line.key}`}
                    aria-label={`Item or service for line ${idx + 1}`}
                    required
                    placeholder="Item or service description"
                    value={line.description}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, description: e.target.value } : l,
                        ),
                      )
                    }
                  />
                </div>
                <div className="grid grid-cols-1 @sm/invoice:grid-cols-2 gap-2.5 @4xl/invoice:col-span-7 @4xl/invoice:grid-cols-7">
                  <div className="@4xl/invoice:col-span-2">
                    <label
                      className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/invoice:hidden"
                      htmlFor={`quantity-${line.key}`}
                    >
                      Qty *
                    </label>
                    <Input
                      id={`quantity-${line.key}`}
                      aria-label={`Qty for line ${idx + 1}`}
                      type="number"
                      step="1"
                      min="1"
                      required
                      placeholder="1"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, quantity: e.target.value } : l,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="@4xl/invoice:col-span-2">
                    <label
                      className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/invoice:hidden"
                      htmlFor={`unit_price-${line.key}`}
                    >
                      Unit LKR *
                    </label>
                    <Input
                      id={`unit_price-${line.key}`}
                      aria-label={`Unit LKR for line ${idx + 1}`}
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="0.00"
                      value={line.unit_price}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? { ...l, unit_price: e.target.value }
                              : l,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="@4xl/invoice:col-span-2">
                    <label
                      className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/invoice:hidden"
                      htmlFor={`tax_rate-${line.key}`}
                    >
                      Tax %
                    </label>
                    <Input
                      id={`tax_rate-${line.key}`}
                      aria-label={`Tax % for line ${idx + 1}`}
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0"
                      value={line.tax_rate}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, tax_rate: e.target.value } : l,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="@4xl/invoice:col-span-1">
                    <label
                      className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/invoice:hidden"
                      htmlFor={`discount_percent-${line.key}`}
                    >
                      Disc %
                    </label>
                    <Input
                      id={`discount_percent-${line.key}`}
                      aria-label={`Disc % for line ${idx + 1}`}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      max="100"
                      placeholder="0"
                      value={line.discount_percent}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? { ...l, discount_percent: e.target.value }
                              : l,
                          ),
                        )
                      }
                    />
                  </div>
                </div>
                <div className="flex justify-end @4xl/invoice:col-span-1">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove line ${idx + 1}`}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#829089] hover:bg-[#fdf2f4] hover:text-[#a32035]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end border-t border-[#e8efeb] pt-4">
            <div className="w-full max-w-sm space-y-1.5 rounded-xl border border-[#e4ebe7] bg-[#f5f8f6] px-4 py-3.5 text-xs">
              <div className="flex items-center justify-between gap-3 text-[#5c6f64]">
                <label htmlFor="invoice-discount-percent">
                  Invoice discount %
                </label>
                <Input
                  id="invoice-discount-percent"
                  aria-label="Invoice discount %"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  max="100"
                  placeholder="0"
                  value={invoiceDiscountPercent}
                  onChange={(e) => setInvoiceDiscountPercent(e.target.value)}
                  className="w-24 text-right tabular-nums"
                />
              </div>
              <div className="flex items-center justify-between gap-3 tabular-nums text-[#5c6f64]">
                <span>Subtotal</span>
                <span className="font-mono font-semibold text-[#16261e]">
                  {financialValue(
                    centsToDecimal(centsAdd(totals.subtotalCents, totals.discountCents)),
                  )}
                </span>
              </div>
              {totals.discountCents !== "0" && (
                <>
                  <div className="flex items-center justify-between gap-3 tabular-nums text-[#5c6f64]">
                    <span>Discount</span>
                    <span className="font-mono font-semibold text-[#a32035]">
                      -{financialValue(centsToDecimal(totals.discountCents))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 tabular-nums text-[#5c6f64]">
                    <span>Subtotal (after discount)</span>
                    <span className="font-mono font-semibold text-[#16261e]">
                      {financialValue(centsToDecimal(totals.subtotalCents))}
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between gap-3 tabular-nums text-[#5c6f64]">
                <span>Tax</span>
                <span className="font-mono font-semibold text-[#16261e]">
                  {financialValue(centsToDecimal(totals.taxCents))}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-3 border-t border-[#d6e2dc] pt-1.5 tabular-nums text-sm font-bold text-[#16261e]">
                <span className="inline-flex items-center gap-1.5">
                  <Receipt className="h-4 w-4 text-[#07865e]" />
                  Total
                </span>
                <span className="font-mono text-[#056b4b]">
                  {financialValue(centsToDecimal(totals.totalCents))}
                </span>
              </div>
            </div>
          </div>

          {/* Desktop actions */}
          <div className="hidden items-center justify-end gap-2.5 border-t border-[#e8efeb] pt-4 md:flex">
            <Link href="/invoices">
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </Link>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending
                ? "Creating..."
                : "Create draft invoice"}
            </Button>
          </div>
        </Card>

        {/* Mobile Sticky Bottom Action Bar */}
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 border-t border-[#e4ebe7] bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
          <Link href="/invoices" className="flex-1">
            <Button type="button" variant="secondary" className="h-11 w-full">
              Cancel
            </Button>
          </Link>
          <Button
            type="submit"
            disabled={createMutation.isPending}
            className="h-11 flex-1"
          >
            {createMutation.isPending ? "Creating..." : "Create draft"}
          </Button>
        </div>
      </form>
      )}
    </div>
  );
}
