import { describe, expect, it, vi } from "vitest";
import { buildInvoicePaymentPlan, emptyPaymentLeg, executeInvoicePaymentPlan, type InvoicePaymentForm } from "../features/workspace/invoice-payment-plan";
import { invoicePaymentFormSchema } from "../lib/validation/schemas";
import { colomboBusinessDate } from "../lib/cash-opening";

const invoiceID = "00000000-0000-4000-8000-000000000001";
const result = { invoice_id: invoiceID, payment_request_id: "receipt", journal_entry_id: "journal", journal_state: "draft", amount: "30.00" };
const form = (legs: InvoicePaymentForm["legs"]): InvoicePaymentForm => ({ payment_date: colomboBusinessDate(), notes: "", legs });
const cheque = { ...emptyPaymentLeg("20.00"), method: "cheque" as const, cheque_number: "001234", bank_name: "Customer bank", cheque_date: "2099-01-01" };

describe("invoice payment planning", () => {
  it("keeps cash, cards and cheques distinct in a partial split", () => {
    let id = 0;
    const plan = buildInvoicePaymentPlan(invoiceID, "100.00", form([
      emptyPaymentLeg("10.01"),
      { ...emptyPaymentLeg("19.99"), method: "card", card_last4: "4242", reference: "AUTH-1" },
      cheque,
    ]), () => `request-${++id}`);
    expect(plan.receipt?.amount).toBe("30.00");
    expect(plan.receipt?.tenders).toEqual([
      { payment_method: "cash", amount: "10.01", reference: "" },
      { payment_method: "card", amount: "19.99", reference: "Visa / ending 4242 / AUTH-1" },
    ]);
    expect(plan.cheques[0]).toMatchObject({ amount: "20.00", cheque_number: "001234", cheque_date: "2099-01-01", invoice_id: invoiceID });
    expect(plan.receipt?.request_id).not.toBe(plan.cheques[0].request_id);
  });

  it("keeps each card's metadata separate", () => {
    const plan = buildInvoicePaymentPlan(invoiceID, "2.00", form([
      { ...emptyPaymentLeg("1.00"), method: "card", card_last4: "1111" },
      { ...emptyPaymentLeg("1.00"), method: "card", card_network: "Mastercard", card_last4: "2222" },
    ]), () => "id");
    expect(plan.receipt?.tenders?.map((leg) => leg.reference)).toEqual(["Visa / ending 1111", "Mastercard / ending 2222"]);
  });

  it("rejects exact-cent over-allocation, zero, exponent and excessive precision", () => {
    expect(() => buildInvoicePaymentPlan(invoiceID, "0.30", form([emptyPaymentLeg("0.10"), emptyPaymentLeg("0.21")]), () => "id")).toThrow("exceed");
    expect(buildInvoicePaymentPlan(invoiceID, "0.30", form([emptyPaymentLeg("0.10"), emptyPaymentLeg("0.20")]), () => "id").receipt?.amount).toBe("0.30");
    for (const amount of ["0", "-1", "1e2", "1.001", ""]) expect(invoicePaymentFormSchema.safeParse(form([emptyPaymentLeg(amount)])).success).toBe(false);
  });

  it("requires cheque identity and a real deposit date, and excludes cheques from receipts", () => {
    for (const patch of [{ cheque_number: " " }, { bank_name: "" }, { cheque_date: "2026-02-30" }]) {
      expect(invoicePaymentFormSchema.safeParse(form([{ ...cheque, ...patch }])).success).toBe(false);
    }
    const plan = buildInvoicePaymentPlan(invoiceID, "20.00", form([cheque]), () => "id");
    expect(plan.receipt).toBeUndefined();
    expect(plan.cheques).toHaveLength(1);
  });

  it("rejects full card numbers while allowing an omitted last-four value", () => {
    expect(invoicePaymentFormSchema.safeParse(form([{ ...emptyPaymentLeg("1"), method: "card", card_last4: "4111111111111111" }])).success).toBe(false);
    expect(invoicePaymentFormSchema.safeParse(form([{ ...emptyPaymentLeg("1"), method: "card" }])).success).toBe(true);
  });

  it("resumes after a cheque failure without submitting a second receipt", async () => {
    let id = 0;
    const plan = buildInvoicePaymentPlan(invoiceID, "100.00", form([emptyPaymentLeg("30.00"), cheque]), () => `id-${++id}`);
    const receipt = vi.fn().mockResolvedValue(result);
    const receive = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue({ id: "cheque" });
    await expect(executeInvoicePaymentPlan(plan, receipt, receive)).rejects.toThrow("network");
    await executeInvoicePaymentPlan(plan, receipt, receive);
    expect(receipt).toHaveBeenCalledTimes(1);
    expect(receive).toHaveBeenCalledTimes(2);
    expect(receive.mock.calls[0][0].request_id).toBe(receive.mock.calls[1][0].request_id);
    await executeInvoicePaymentPlan(plan, receipt, receive);
    expect(receive).toHaveBeenCalledTimes(2);
  });

  it("reuses a receipt idempotency key when its response is lost", async () => {
    const plan = buildInvoicePaymentPlan(invoiceID, "30", form([emptyPaymentLeg("30")]), () => "same-request");
    const receipt = vi.fn().mockRejectedValueOnce(new Error("response lost")).mockResolvedValue(result);
    const receive = vi.fn();
    await expect(executeInvoicePaymentPlan(plan, receipt, receive)).rejects.toThrow();
    await executeInvoicePaymentPlan(plan, receipt, receive);
    expect(receipt.mock.calls.map(([payload]) => payload.request_id)).toEqual(["same-request", "same-request"]);
    expect(receive).not.toHaveBeenCalled();
  });
});
