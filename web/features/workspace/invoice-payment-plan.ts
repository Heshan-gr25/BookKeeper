import type { z } from "zod";
import { invoicePaymentFormSchema } from "../../lib/validation/schemas";
import type { InvoiceCollectionPayload, InvoiceCollectionResult } from "../../lib/api/workspace";
import type { ReceiveChequePayload } from "../../lib/api/cheques";
import { centsAdd, centsCompare, centsToDecimal, decimalToCents } from "./branch-books";

export type InvoicePaymentForm = z.infer<typeof invoicePaymentFormSchema>;
export type PaymentLeg = InvoicePaymentForm["legs"][number];
export function emptyPaymentLeg(amount = ""): PaymentLeg {
  return { method: "cash", amount, reference: "", card_network: "Visa", card_last4: "", cheque_number: "", bank_name: "", cheque_date: "" };
}

export type InvoicePaymentPlan = {
  receipt?: InvoiceCollectionPayload;
  cheques: ReceiveChequePayload[];
  receiptResult?: InvoiceCollectionResult;
  savedChequeIDs: string[];
};

export function buildInvoicePaymentPlan(invoiceID: string, available: string, values: InvoicePaymentForm, requestID: () => string): InvoicePaymentPlan {
  const data = invoicePaymentFormSchema.parse(values);
  const total = data.legs.reduce((sum, leg) => centsAdd(sum, decimalToCents(leg.amount)), "0");
  if (centsCompare(total, decimalToCents(available)) > 0) throw new Error("Payments exceed the available invoice balance.");
  const immediate = data.legs.filter((leg) => leg.method !== "cheque");
  const tenders = immediate.map((leg) => ({
    payment_method: leg.method as "cash" | "card" | "bank_transfer",
    amount: leg.amount,
    reference: leg.method === "card" ? [leg.card_network, leg.card_last4 ? `ending ${leg.card_last4}` : "", leg.reference].filter(Boolean).join(" / ") : leg.reference,
  }));
  return {
    receipt: tenders.length ? {
      request_id: requestID(),
      amount: centsToDecimal(immediate.reduce((sum, leg) => centsAdd(sum, decimalToCents(leg.amount)), "0")),
      payment_date: data.payment_date,
      reference: tenders.length === 1 ? tenders[0].reference : "Split payment",
      notes: data.notes,
      tenders,
    } : undefined,
    cheques: data.legs.filter((leg) => leg.method === "cheque").map((leg) => ({
      request_id: requestID(), invoice_id: invoiceID, amount: leg.amount,
      cheque_number: leg.cheque_number, bank_name: leg.bank_name,
      received_date: data.payment_date, cheque_date: leg.cheque_date, notes: data.notes,
    })),
    savedChequeIDs: [],
  };
}

// Keep the same plan and request IDs after failure. Completed steps are skipped;
// requests with an unknown outcome are replayed through the API's idempotency keys.
export async function executeInvoicePaymentPlan(plan: InvoicePaymentPlan, receipt: (payload: InvoiceCollectionPayload) => Promise<InvoiceCollectionResult>, cheque: (payload: ReceiveChequePayload) => Promise<{ id: string }>) {
  if (plan.receipt && !plan.receiptResult) plan.receiptResult = await receipt(plan.receipt);
  for (const payload of plan.cheques) {
    if (plan.savedChequeIDs.includes(payload.request_id)) continue;
    await cheque(payload);
    plan.savedChequeIDs.push(payload.request_id);
  }
}
