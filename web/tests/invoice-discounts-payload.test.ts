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
      discount_percent: "5",
      lines: [
        { description: "A", quantity: "1", unit_price: "100.00", tax_rate: "15", discount_percent: "0" },
      ],
    };
    expect(payload.discount_percent).toBe("5");
    const t = computeInvoiceTotalsCents(
      payload.lines.map((l) => ({
        quantity: l.quantity,
        unit_price: l.unit_price,
        tax_rate: l.tax_rate ?? "0",
        discount_percent: l.discount_percent ?? "0",
      })),
      payload.discount_percent!,
    );
    expect(centsToDecimal(t.totalCents)).toBe("109.25");
  });
});
