"use client";

import Link from "next/link";
import { ChequeNumberInput } from "./cheque-number-input";
import { useRef, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import {
  Banknote,
  Check,
  CreditCard,
  FileCheck2,
  Landmark,
  Plus,
  Trash2,
} from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useInvoicePaymentMutation } from "@/hooks/use-invoice-payment-queries";
import {
  buildInvoicePaymentPlan,
  emptyPaymentLeg,
  type InvoicePaymentForm,
  type InvoicePaymentPlan,
} from "@/features/workspace/invoice-payment-plan";
import {
  centsAdd,
  centsCompare,
  centsSubtract,
  centsToDecimal,
  decimalToCents,
  financialValue,
} from "@/features/workspace/branch-books";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { invoicePaymentFormSchema } from "@/lib/validation/schemas";
import type { WorkspaceInvoiceItem } from "@/lib/api/types";
import { Button, Input, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";

const methods = [
  { value: "cash", label: "Cash", icon: Banknote },
  { value: "card", label: "Card", icon: CreditCard },
  { value: "bank_transfer", label: "Bank transfer", icon: Landmark },
  { value: "cheque", label: "Cheque", icon: FileCheck2 },
] as const;

export function InvoicePaymentEditor({
  invoice,
  onRecorded,
  onBusyChange,
}: {
  invoice: WorkspaceInvoiceItem;
  onRecorded?: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { accessToken } = useWorkspaceSession();
  const [available] = useState(
    () => invoice.available_to_collect || invoice.outstanding,
  );
  const payment = useInvoicePaymentMutation(accessToken, invoice);
  const plan = useRef<InvoicePaymentPlan | null>(null);
  const submitting = useRef(false);
  const [locked, setLocked] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const { register, control, watch, setValue, handleSubmit } =
    useForm<InvoicePaymentForm>({
      defaultValues: {
        payment_date: colomboBusinessDate(),
        notes: "",
        legs: [emptyPaymentLeg(available)],
      },
    });
  const { fields, append, remove } = useFieldArray({ control, name: "legs" });
  const legs = watch("legs");
  const total = legs.reduce(
    (sum, leg) => centsAdd(sum, decimalToCents(leg.amount)),
    "0",
  );
  const availableCents = decimalToCents(available);
  const overpaid = centsCompare(total, availableCents) > 0;
  const remaining = overpaid
    ? centsSubtract(total, availableCents)
    : centsSubtract(availableCents, total);
  const hasCheque = legs.some((leg) => leg.method === "cheque");
  const hasReceipt = legs.some((leg) => leg.method !== "cheque");
  const submit = handleSubmit(async (values) => {
    if (submitting.current) return;
    setError("");
    if (!plan.current) {
      const parsed = invoicePaymentFormSchema.safeParse(values);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const row =
          typeof issue.path[1] === "number"
            ? `Payment ${issue.path[1] + 1}: `
            : "";
        setError(row + issue.message);
        return;
      }
      try {
        plan.current = buildInvoicePaymentPlan(
          invoice.id,
          available,
          parsed.data,
          () => crypto.randomUUID(),
        );
      } catch (failure) {
        setError(
          failure instanceof Error ? failure.message : "Check payment amounts.",
        );
        return;
      }
    }
    submitting.current = true;
    onBusyChange?.(true);
    setLocked(true);
    try {
      await payment.mutateAsync(plan.current);
      setComplete(true);
      onRecorded?.();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not record payment.",
      );
    } finally {
      submitting.current = false;
      onBusyChange?.(false);
    }
  });

  if (complete)
    return (
      <div
        role="status"
        className="space-y-4 rounded-lg border border-[#ccebd9] bg-[#f0f8f4] p-5"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-[#056b4b]">
          <Check className="h-5 w-5" />
          Payment recorded
        </div>
        {plan.current?.receiptResult && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            Receipt{" "}
            <StatusBadge status={plan.current.receiptResult.journal_state} />
            <Link
              className="text-[#056b4b] underline"
              href={`/journals?search=${encodeURIComponent(plan.current.receiptResult.journal_entry_id)}`}
            >
              View journal
            </Link>
          </p>
        )}
        {hasCheque && (
          <p className="text-sm text-[#4a5c53]">
            Cheques are registered and await deposit and clearance.{" "}
            <Link
              className="text-[#056b4b] underline"
              href={`/cheques?invoice_id=${encodeURIComponent(invoice.id)}`}
            >
              View cheques
            </Link>
          </p>
        )}
        <p className="text-xs text-[#5c6f64]">
          The invoice balance updates when the related journals are posted.
        </p>
        <Link
          className="inline-block text-sm font-semibold text-[#056b4b] underline"
          href="/invoices"
        >
          Back to invoices
        </Link>
      </div>
    );

  if (centsCompare(decimalToCents(available), "0") <= 0)
    return (
      <p className="text-sm text-[#5c6f64]">
        No unreserved balance is available for collection. Review pending
        receipts and cheques before recording another payment.
      </p>
    );

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e4ebe7] pb-4">
        <div>
          <p className="text-xs text-[#5c6f64]">Available to collect</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-[#16261e]">
            {financialValue(available)}
          </p>
        </div>
        <label
          className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
          htmlFor="invoice-payment-date"
        >
          Received on
          <Input
            id="invoice-payment-date"
            type="date"
            max={colomboBusinessDate()}
            disabled={locked}
            {...register("payment_date")}
          />
        </label>
      </div>
      <fieldset
        disabled={locked}
        className="min-w-0 space-y-4 disabled:opacity-70"
      >
        <legend className="sr-only">Payment methods and amounts</legend>
        {fields.map((field, index) => {
          const leg = legs[index];
          const prefix = `payment-${field.id}`;
          return (
            <section
              key={field.id}
              aria-label={`Payment ${index + 1}`}
              className="min-w-0 space-y-4 rounded-lg border border-[#e4ebe7] p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[#16261e]">
                  {fields.length > 1
                    ? `Payment ${index + 1}`
                    : "Payment method"}
                </h3>
                {fields.length > 1 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove payment ${index + 1}`}
                    onClick={() => remove(index)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <div
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                role="group"
                aria-label={`Method for payment ${index + 1}`}
              >
                {methods.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    disabled={locked}
                    aria-pressed={leg.method === value}
                    onClick={() => setValue(`legs.${index}.method`, value)}
                    className={`flex min-h-11 items-center justify-center gap-2 rounded-md border px-2 text-xs font-medium transition-colors duration-(--duration-fast) ease-(--ease-out) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#07865e] ${leg.method === value ? "border-[#07865e] bg-[#eaf7f1] text-[#056b4b]" : "border-[#dce5e0] bg-white text-[#5c6f64] hover:border-[#a4c3b3]"}`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label
                  className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
                  htmlFor={`${prefix}-amount`}
                >
                  Amount (LKR)
                  <Input
                    id={`${prefix}-amount`}
                    inputMode="decimal"
                    placeholder="0.00"
                    className="text-right tabular-nums"
                    {...register(`legs.${index}.amount`)}
                  />
                </label>
                {leg.method === "cash" && (
                  <label
                    className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
                    htmlFor={`${prefix}-note`}
                  >
                    Receipt note (optional)
                    <Input
                      id={`${prefix}-note`}
                      maxLength={60}
                      placeholder="Counter or receipt number"
                      {...register(`legs.${index}.reference`)}
                    />
                  </label>
                )}
                {leg.method === "bank_transfer" && (
                  <label
                    className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
                    htmlFor={`${prefix}-transfer`}
                  >
                    Transfer reference
                    <Input
                      id={`${prefix}-transfer`}
                      maxLength={60}
                      placeholder="Bank transaction reference"
                      {...register(`legs.${index}.reference`)}
                    />
                  </label>
                )}
                {leg.method === "card" && (
                  <>
                    <div className="space-y-1.5 text-xs font-medium text-[#4a5c53]">
                      <span>Card network</span>
                      <CustomSelect
                        disabled={locked}
                        ariaLabel={`Card network for payment ${index + 1}`}
                        variant="form"
                        value={leg.card_network}
                        onChange={(value) =>
                          setValue(`legs.${index}.card_network`, value)
                        }
                        options={[
                          "Visa",
                          "Mastercard",
                          "Amex",
                          "Local debit",
                          "Other",
                        ]}
                      />
                    </div>
                    <label
                      className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
                      htmlFor={`${prefix}-last4`}
                    >
                      Last four digits (optional)
                      <Input
                        id={`${prefix}-last4`}
                        inputMode="numeric"
                        maxLength={4}
                        autoComplete="off"
                        placeholder="4242"
                        {...register(`legs.${index}.card_last4`)}
                      />
                    </label>
                    <label
                      className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
                      htmlFor={`${prefix}-pos`}
                    >
                      POS / approval reference
                      <Input
                        id={`${prefix}-pos`}
                        maxLength={60}
                        placeholder="From the terminal receipt"
                        {...register(`legs.${index}.reference`)}
                      />
                    </label>
                  </>
                )}
                {leg.method === "cheque" && (
                  <>
                    <label
                      className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
                      htmlFor={`${prefix}-number`}
                    >
                      Cheque number
                      <Controller
                        name={`legs.${index}.cheque_number`}
                        control={control}
                        render={({ field }) => (
                          <ChequeNumberInput
                            id={`${prefix}-number`}
                            name={field.name}
                            value={field.value}
                            onValueChange={field.onChange}
                            onBlur={field.onBlur}
                          />
                        )}
                      />
                    </label>
                    <label
                      className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
                      htmlFor={`${prefix}-bank`}
                    >
                      Cheque bank
                      <Input
                        id={`${prefix}-bank`}
                        maxLength={100}
                        placeholder="Bank shown on the cheque"
                        {...register(`legs.${index}.bank_name`)}
                      />
                    </label>
                    <label
                      className="space-y-1.5 text-xs font-medium text-[#4a5c53]"
                      htmlFor={`${prefix}-date`}
                    >
                      Cheque date / deposit from
                      <Input
                        id={`${prefix}-date`}
                        type="date"
                        {...register(`legs.${index}.cheque_date`)}
                      />
                    </label>
                  </>
                )}
              </div>
              {leg.method === "cheque" && (
                <p className="text-xs leading-relaxed text-[#6b7d73]">
                  Use the date printed on the cheque. A future-dated cheque
                  stays on hold until that date; it counts as collected only
                  after clearance posts.
                </p>
              )}
            </section>
          );
        })}
        <Button
          type="button"
          disabled={locked || fields.length >= 5}
          onClick={() =>
            append(
              emptyPaymentLeg(
                centsCompare(remaining, "0") > 0
                  ? centsToDecimal(remaining)
                  : "",
              ),
            )
          }
        >
          <Plus className="h-4 w-4" />
          Add another payment method
        </Button>
        <label
          className="block space-y-1.5 text-xs font-medium text-[#4a5c53]"
          htmlFor="invoice-payment-notes"
        >
          Notes (optional)
          <Input
            id="invoice-payment-notes"
            maxLength={500}
            {...register("notes")}
          />
        </label>
      </fieldset>
      <dl
        aria-live="polite"
        className="space-y-2 border-y border-[#e4ebe7] py-4 text-sm tabular-nums"
      >
        <div className="flex justify-between gap-4">
          <dt>Recording now</dt>
          <dd className="font-semibold">
            {financialValue(centsToDecimal(total))}
          </dd>
        </div>
        <div
          className={`flex justify-between gap-4 ${overpaid ? "text-[#a32035]" : "text-[#5c6f64]"}`}
        >
          <dt>{overpaid ? "Over allocated" : "Unallocated balance"}</dt>
          <dd>{financialValue(centsToDecimal(remaining))}</dd>
        </div>
      </dl>
      {!overpaid && centsCompare(remaining, "0") > 0 && (
        <p className="text-xs text-[#5c6f64]">
          This is a partial collection. The unallocated balance remains due.
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-[#f3c6cc] bg-[#fdf2f4] p-3 text-sm text-[#a32035]"
        >
          <p>{error}</p>
          {locked && (
            <p className="text-xs">
              The invoice and some payment steps may already be saved. Retry
              continues this payment with the same references. You can also
              review it in the Invoices list.
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-sm text-xs leading-relaxed text-[#6b7d73]">
          {hasCheque && hasReceipt
            ? "Money received and cheques are saved separately. Cheques await bank clearance."
            : hasCheque
              ? "Registering a cheque reserves this balance until clearance or cancellation."
              : "Receipts follow the existing approval and posting workflow."}
        </p>
        <Button
          type="submit"
          variant="primary"
          disabled={
            payment.isPending || overpaid || centsCompare(total, "0") <= 0
          }
        >
          {payment.isPending
            ? "Recording…"
            : locked
              ? "Retry payment"
              : invoice.status === "draft"
                ? "Issue invoice and record"
                : hasReceipt
                  ? "Record payment"
                  : "Receive cheque"}
        </Button>
      </div>
    </form>
  );
}
