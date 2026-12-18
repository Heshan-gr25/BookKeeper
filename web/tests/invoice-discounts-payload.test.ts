import { describe, expect, it } from "vitest";
import type { CreateInvoicePayload } from "../lib/api/workspace";
import { computeInvoiceTotalsCents, centsToDecimal } from "../features/workspace/branch-books";

describe("invoice discount payload", () => {
  it("payload carries invoice and line discount percents", () => {
    const payload: CreateInvoicePayload = {
      customer_id: "c",
      invoice_number: "",
      invoice_date: "2026-12-18",
      due_date: "2026-12-18",
      discount_type: "percent",
      discount_percent: "5",
      lines: [
        { description: "A", quantity: "1", unit_price: "100.00", tax_rate: "15", discount_type: "percent", discount_percent: "0" },
      ],
    };
    expect(payload.discount_percent).toBe("5");
    const t = computeInvoiceTotalsCents(
      payload.lines.map((l) => ({
        quantity: l.quantity,
        unit_price: l.unit_price,
        tax_rate: l.tax_rate ?? "0",
        discount_type: l.discount_type ?? "percent",
        discount_percent: l.discount_percent ?? "0",
        discount_amount: l.discount_amount ?? "",
      })),
      {
        discount_type: payload.discount_type ?? "percent",
        discount_percent: payload.discount_percent ?? "0",
        discount_amount: payload.discount_amount ?? "",
      },
    );
    expect(centsToDecimal(t.totalCents)).toBe("109.25");
  });

  it("payload carries fixed-amount discounts at both levels", () => {
    const payload: CreateInvoicePayload = {
      customer_id: "c",
      invoice_number: "",
      invoice_date: "2026-12-18",
      due_date: "2026-12-18",
      discount_type: "amount",
      discount_amount: "15.00",
      lines: [
        { description: "A", quantity: "1", unit_price: "100.00", tax_rate: "0", discount_type: "amount", discount_amount: "5.00" },
      ],
    };
    expect(payload.discount_type).toBe("amount");
    expect(payload.lines[0].discount_amount).toBe("5.00");
    const t = computeInvoiceTotalsCents(
      payload.lines.map((l) => ({
        quantity: l.quantity,
        unit_price: l.unit_price,
        tax_rate: l.tax_rate ?? "0",
        discount_type: l.discount_type ?? "percent",
        discount_percent: l.discount_percent ?? "0",
        discount_amount: l.discount_amount ?? "",
      })),
      {
        discount_type: payload.discount_type ?? "percent",
        discount_percent: payload.discount_percent ?? "0",
        discount_amount: payload.discount_amount ?? "",
      },
    );
    // 100.00 gross - 5.00 line discount = 95.00, less the 15.00 invoice discount
    expect(centsToDecimal(t.totalCents)).toBe("80.00");
  });

  it("payload carries the paid-now method", () => {
    const payload: CreateInvoicePayload = {
      customer_id: "c",
      invoice_number: "",
      invoice_date: "2026-12-18",
      due_date: "2026-12-18",
      pay_now: true,
      payment_method: "card",
      payment_reference: "CARD-1",
      lines: [{ description: "A", quantity: "1", unit_price: "100.00", tax_rate: "0" }],
    };
    expect(payload.pay_now).toBe(true);
    expect(payload.payment_method).toBe("card");
    expect(payload.payment_reference).toBe("CARD-1");
  });
});
