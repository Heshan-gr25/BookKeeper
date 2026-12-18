"use client";

import { colomboBusinessDate } from "@/lib/cash-opening";
import { canEnterInvoices } from "@/features/workspace/invoice-access";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Clock,
  CreditCard,
  Landmark,
  Lock,
  Plus,
  Receipt,
  Trash2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SetupRequiredCard } from "@/components/branch/setup-card";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  getNextDocumentNumber,
  type InvoiceDiscountType,
  type InvoicePaymentMethod,
} from "@/lib/api/workspace";
import {
  useCreateWorkspaceInvoiceMutation,
  useWorkspaceCustomers,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import {
  centsAdd,
  centsCompare,
  centsMultiply,
  centsToDecimal,
  computeInvoiceTotalsCents,
  decimalToCents,
  financialValue,
  normalizePaymentAmount,
  taxPercentDecimal,
} from "@/features/workspace/branch-books";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";

type DraftInvoiceLine = {
  key: number;
  description: string;
  quantity: string;
  unit_price: string;
  tax_rate: string;
  discount_type: InvoiceDiscountType;
  discount_percent: string;
  discount_amount: string;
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
    helper: "The customer pays after a credit period. Choose a due date below.",
  },
  {
    value: "cash",
    label: "Cash — due now",
    helper: "Payment is due on the issue date, so the due date is locked to today.",
  },
];

const PAYMENT_METHODS: ReadonlyArray<{
  value: InvoicePaymentMethod;
  label: string;
  icon: LucideIcon;
  placeholder: string;
}> = [
  { value: "cash", label: "Cash", icon: Banknote, placeholder: "Optional note, e.g. counter 2" },
  { value: "card", label: "Card", icon: CreditCard, placeholder: "Card terminal reference" },
  { value: "bank_transfer", label: "Bank transfer", icon: Landmark, placeholder: "Bank transfer reference" },
];

const DISCOUNT_MODES: ReadonlyArray<{ value: InvoiceDiscountType; label: string }> = [
  { value: "percent", label: "%" },
  { value: "amount", label: "LKR" },
];

const NO_INVOICE_DISCOUNT = { discount_type: "percent" as const, discount_percent: "0", discount_amount: "" };

function emptyLine(key: number): DraftInvoiceLine {
  return {
    key,
    description: "",
    quantity: "1",
    unit_price: "",
    tax_rate: "0",
    discount_type: "percent",
    discount_percent: "0",
    discount_amount: "",
  };
}

function lineGrossCents(line: DraftInvoiceLine) {
  return centsMultiply(
    decimalToCents(line.unit_price),
    /^\d+$/.test(line.quantity) ? line.quantity : "0",
  );
}

// Percent discounts accept 0-100; a fixed LKR amount may not exceed the base it
// discounts. Returns the message fragment to append to the field name, or null.
function discountError(
  mode: InvoiceDiscountType,
  percent: string,
  amount: string,
  baseCents: string,
): string | null {
  if (mode === "percent") {
    const value = Number(percent);
    if (percent.trim() === "" || !Number.isFinite(value) || value < 0 || value > 100) {
      return "must be a percentage between 0 and 100.";
    }
    return null;
  }
  const normalized = normalizePaymentAmount(amount);
  if (!normalized) return "must be a valid LKR amount.";
  if (centsCompare(decimalToCents(normalized), baseCents) > 0) {
    return `cannot exceed ${financialValue(centsToDecimal(baseCents))}.`;
  }
  return null;
}

function SegmentedToggle<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
  size = "md",
}: {
  ariaLabel: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; icon?: LucideIcon }>;
  onChange: (value: T) => void;
  size?: "sm" | "md";
}) {
  return (
    <div
      className={`flex rounded-xl border border-[#dce5e0] bg-[#f5f8f6] p-0.5 ${
        size === "sm" ? "w-auto" : "w-full"
      }`}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[10px] font-semibold transition-colors ${
              size === "sm" ? "px-2 py-1 text-[11px]" : "px-3 py-2 text-xs"
            } ${
              active
                ? "bg-white text-[#056b4b] shadow-xs"
                : "text-[#5c6f64] hover:text-[#16261e]"
            }`}
          >
            {Icon ? <Icon className="h-3.5 w-3.5" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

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
  const [lines, setLines] = useState<DraftInvoiceLine[]>([emptyLine(0)]);
  const [invoiceDiscountType, setInvoiceDiscountType] = useState<InvoiceDiscountType>("percent");
  const [invoiceDiscountPercent, setInvoiceDiscountPercent] = useState("0");
  const [invoiceDiscountAmount, setInvoiceDiscountAmount] = useState("");
  const [payNow, setPayNow] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>("cash");
  const [paymentReference, setPaymentReference] = useState("");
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
  const activeMethod =
    PAYMENT_METHODS.find((method) => method.value === paymentMethod) ?? PAYMENT_METHODS[0];

  const lineInputs = lines.map((line) => ({
    quantity: line.quantity,
    unit_price: line.unit_price,
    tax_rate: line.tax_rate,
    discount_type: line.discount_type,
    discount_percent: line.discount_percent,
    discount_amount: line.discount_amount,
  }));
  const totals = computeInvoiceTotalsCents(lineInputs, {
    discount_type: invoiceDiscountType,
    discount_percent: invoiceDiscountPercent,
    discount_amount: invoiceDiscountAmount,
  });
  // The discountable net (line gross minus line discounts) caps a fixed invoice discount.
  const netSumCents = computeInvoiceTotalsCents(lineInputs, NO_INVOICE_DISCOUNT).subtotalCents;

  const chooseTerm = (term: InvoiceTerm) => {
    setInvoiceType(term);
    if (term === "cash") setPayNow(true);
  };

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
    for (let i = 0; i < lines.length; i++) {
      const message = discountError(
        lines[i].discount_type,
        lines[i].discount_percent,
        lines[i].discount_amount,
        lineGrossCents(lines[i]),
      );
      if (message) {
        setError(`Line ${i + 1} discount ${message}`);
        return;
      }
    }
    const invoiceDiscountMessage = discountError(
      invoiceDiscountType,
      invoiceDiscountPercent,
      invoiceDiscountAmount,
      netSumCents,
    );
    if (invoiceDiscountMessage) {
      setError(`Invoice discount ${invoiceDiscountMessage}`);
      return;
    }
    const normalizedInvoiceAmount = normalizePaymentAmount(invoiceDiscountAmount) ?? "0.00";
    try {
      await createMutation.mutateAsync({
        customer_id: customerId,
        invoice_type: invoiceType,
        invoice_number: "",
        invoice_date: todayIso,
        due_date: invoiceType === "cash" ? todayIso : dueDate,
        discount_type: invoiceDiscountType,
        discount_percent: invoiceDiscountType === "percent" ? invoiceDiscountPercent.trim() || "0" : "0",
        discount_amount: invoiceDiscountType === "amount" ? normalizedInvoiceAmount : "0",
        pay_now: payNow,
        payment_method: payNow ? paymentMethod : undefined,
        payment_reference: payNow ? paymentReference.trim() : undefined,
        lines: normalizedLines.map((l) => ({
          description: l.description.trim(),
          quantity: l.quantity,
          unit_price: l.unitPrice!,
          tax_rate: l.taxRate!,
          discount_type: l.discount_type,
          discount_percent:
            l.discount_type === "percent" ? l.discount_percent.trim() || "0" : "0",
          discount_amount:
            l.discount_type === "amount"
              ? normalizePaymentAmount(l.discount_amount) ?? "0.00"
              : "0",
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
        subtitle="Fill in the invoice like the printed document, then choose how it is paid. Invoice number and issued time are assigned and locked by the server."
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
        {/* Invoice document */}
        <div className="overflow-hidden rounded-md border border-[#e4ebe7] bg-white shadow-[0_1px_3px_rgba(22,38,30,0.035)]">
          <div className="border-b border-[#e8efeb] bg-[#fafcfb] px-5 py-4">
            <div className="grid gap-5 @2xl/invoice:grid-cols-2">
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#5c6f64]">
                  Issued by
                </p>
                <p className="mt-1 text-sm font-bold text-[#16261e]">
                  {tenant?.name ?? "This branch"}
                </p>
                <p className="mt-0.5 text-xs text-[#6b7d73]">
                  Tax invoice · {activeTerm.label}
                </p>
              </div>
              <div className="min-w-0 @2xl/invoice:text-right">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#5c6f64]">
                  Invoice
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 @2xl/invoice:justify-end">
                  <span className="font-mono text-sm font-bold text-[#16261e]">
                    {nextInvoiceQuery.data?.next_number ?? "Loading..."}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#e3ece7] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#056b4b]">
                    <Lock className="h-3 w-3" />
                    Auto
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#6b7d73]">
                  Issued <span className="font-mono font-semibold text-[#4a5c53]">{formattedIssuedAt}</span>
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-6 border-b border-[#e8efeb] px-5 py-5 @3xl/invoice:grid-cols-2">
            <section className="space-y-3">
              <h2 className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#5c6f64]">
                Bill to
              </h2>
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
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Payment terms
                </span>
                <SegmentedToggle
                  ariaLabel="Payment terms"
                  value={invoiceType}
                  onChange={chooseTerm}
                  options={PAYMENT_TERMS.map((term) => ({ value: term.value, label: term.label }))}
                />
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
                    : "The customer may pay any time before this date."}
                </p>
              </div>
            </section>
          </div>

          <div className="space-y-4 px-5 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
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
                  setLines((prev) => [...prev, emptyLine(key)]);
                }}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add line
              </Button>
            </div>

            {/* Desktop header */}
            <div className="hidden items-center gap-3 border-b border-[#e8efeb] pb-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#7c8982] @4xl/invoice:grid @4xl/invoice:grid-cols-[minmax(0,1fr)_4rem_7.5rem_4.5rem_10rem_7rem_2.5rem]">
              <div>Item / service</div>
              <div>Qty</div>
              <div>Unit (LKR)</div>
              <div>Tax %</div>
              <div>Discount</div>
              <div className="text-right">Amount</div>
              <div>
                <span className="sr-only">Remove</span>
              </div>
            </div>

            <div className="space-y-3">
              {lines.map((line, idx) => (
                <div
                  key={line.key}
                  role="group"
                  aria-label={`Invoice line ${idx + 1}`}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-[#e8efeb] bg-[#fafcfb] p-3 @4xl/invoice:grid-cols-[minmax(0,1fr)_4rem_7.5rem_4.5rem_10rem_7rem_2.5rem] @4xl/invoice:items-center @4xl/invoice:border-0 @4xl/invoice:border-b @4xl/invoice:rounded-none @4xl/invoice:bg-transparent @4xl/invoice:px-0 @4xl/invoice:py-2.5"
                >
                  <strong className="@4xl/invoice:hidden text-xs">
                    Line {idx + 1}
                  </strong>
                  <div className="min-w-0">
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
                  <div className="grid grid-cols-2 gap-2.5 @sm/invoice:grid-cols-3 @4xl/invoice:col-span-5 @4xl/invoice:grid-cols-5">
                    <div>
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
                    <div>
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
                    <div>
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
                    <div className="col-span-2 @sm/invoice:col-span-3 @4xl/invoice:col-span-2">
                      <label
                        className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/invoice:hidden"
                        htmlFor={`discount-${line.key}`}
                      >
                        Discount
                      </label>
                      <div className="flex items-center gap-1.5">
                        <SegmentedToggle
                          ariaLabel={`Discount mode for line ${idx + 1}`}
                          size="sm"
                          value={line.discount_type}
                          onChange={(value) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, discount_type: value } : l,
                              ),
                            )
                          }
                          options={DISCOUNT_MODES}
                        />
                        {line.discount_type === "percent" ? (
                          <Input
                            id={`discount-${line.key}`}
                            aria-label={`Discount percent for line ${idx + 1}`}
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
                        ) : (
                          <Input
                            id={`discount-${line.key}`}
                            aria-label={`Discount amount for line ${idx + 1}`}
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            value={line.discount_amount}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, discount_amount: e.target.value }
                                    : l,
                                ),
                              )
                            }
                          />
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs font-semibold tabular-nums text-[#16261e] @4xl/invoice:col-span-1">
                    <span className="mr-2 text-[11px] font-semibold text-[#5c6f64] @4xl/invoice:hidden">
                      Amount
                    </span>
                    {financialValue(centsToDecimal(totals.lineNetCents[idx] ?? "0"))}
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
          </div>

          <div className="flex justify-end border-t border-[#e8efeb] px-5 py-4">
            <div className="w-full max-w-sm space-y-1.5 rounded-xl border border-[#e4ebe7] bg-[#f5f8f6] px-4 py-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[#5c6f64]">
                <label htmlFor="invoice-discount">Invoice discount</label>
                <div className="flex items-center gap-1.5">
                  <SegmentedToggle
                    ariaLabel="Invoice discount mode"
                    size="sm"
                    value={invoiceDiscountType}
                    onChange={setInvoiceDiscountType}
                    options={DISCOUNT_MODES}
                  />
                  {invoiceDiscountType === "percent" ? (
                    <Input
                      id="invoice-discount"
                      aria-label="Invoice discount percent"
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
                  ) : (
                    <Input
                      id="invoice-discount"
                      aria-label="Invoice discount amount"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={invoiceDiscountAmount}
                      onChange={(e) => setInvoiceDiscountAmount(e.target.value)}
                      className="w-24 text-right tabular-nums"
                    />
                  )}
                </div>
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
        </div>

        {/* Payment */}
        <Card className="space-y-4">
          <div>
            <h2 className="text-sm font-bold text-[#16261e]">Payment</h2>
            <p className="mt-1 text-xs text-[#6b7d73]">
              {payNow
                ? "The invoice is issued now and a receipt is created with it. The receipt follows the normal approval queue, so it reaches the ledger once approved."
                : "Create the invoice now and record the collection from the Invoices list once the customer pays."}
            </p>
          </div>

          <SegmentedToggle
            ariaLabel="When is this invoice paid?"
            value={payNow ? "now" : "later"}
            onChange={(value) => setPayNow(value === "now")}
            options={[
              { value: "now", label: "Paid now", icon: Banknote },
              { value: "later", label: "Pay later", icon: Clock },
            ]}
          />

          {payNow && (
            <div className="space-y-4 rounded-xl border border-[#e8efeb] bg-[#fafcfb] p-4">
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Payment method
                </span>
                <SegmentedToggle
                  ariaLabel="Payment method"
                  value={paymentMethod}
                  onChange={setPaymentMethod}
                  options={PAYMENT_METHODS.map((method) => ({
                    value: method.value,
                    label: method.label,
                    icon: method.icon,
                  }))}
                />
              </div>
              <div>
                <label
                  className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
                  htmlFor="paymentReference"
                >
                  Reference
                </label>
                <Input
                  id="paymentReference"
                  placeholder={activeMethod.placeholder}
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                />
                <p className="mt-1.5 text-xs text-[#6b7d73]">
                  {payNow
                    ? `Recorded on the ${activeMethod.label.toLowerCase()} receipt for ${financialValue(
                        centsToDecimal(totals.totalCents),
                      )}.`
                    : ""}
                </p>
              </div>
            </div>
          )}
        </Card>

        {/* Desktop actions */}
        <div className="hidden items-center justify-end gap-2.5 md:flex">
          <Link href="/invoices">
            <Button type="button" variant="secondary">
              Cancel
            </Button>
          </Link>
          <Button type="submit" disabled={createMutation.isPending}>
            {createMutation.isPending
              ? "Creating..."
              : payNow
                ? "Create and record payment"
                : "Create draft invoice"}
          </Button>
        </div>
      </form>
      )}

      {/* Mobile Sticky Bottom Action Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 border-t border-[#e4ebe7] bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
        <Link href="/invoices" className="flex-1">
          <Button type="button" variant="secondary" className="h-11 w-full">
            Cancel
          </Button>
        </Link>
        <Button
          type="submit"
          form=""
          disabled={createMutation.isPending}
          className="h-11 flex-1"
          onClick={handleSubmit}
        >
          {createMutation.isPending ? "Creating..." : payNow ? "Create + pay" : "Create draft"}
        </Button>
      </div>
    </div>
  );
}
