import { describe, expect, it } from "vitest";
import { computeInvoiceTotalsCents, centsToDecimal } from "../features/workspace/branch-books";

describe("computeInvoiceTotalsCents", () => {
  it("taxes the discounted line net", () => {
    const t = computeInvoiceTotalsCents([{ quantity: "2", unit_price: "100.00", tax_rate: "15", discount_percent: "5" }], "0");
    expect(centsToDecimal(t.subtotalCents)).toBe("190.00");
    expect(centsToDecimal(t.discountCents)).toBe("10.00");
    expect(centsToDecimal(t.taxCents)).toBe("28.50");
    expect(centsToDecimal(t.totalCents)).toBe("218.50");
  });
  it("distributes the invoice discount with the last line absorbing residue", () => {
    const lines = ["100.00", "100.00", "100.00"].map((unit_price) => ({ quantity: "1", unit_price, tax_rate: "0", discount_percent: "0" }));
    const t = computeInvoiceTotalsCents(lines, "5");
    expect(centsToDecimal(t.subtotalCents)).toBe("285.00");
    expect(t.lineDiscountCents.map(centsToDecimal)).toEqual(["5.00", "5.00", "5.00"]);
    expect(centsToDecimal(t.discountCents)).toBe("15.00");
  });
  it("matches today's output when no discount is entered", () => {
    const t = computeInvoiceTotalsCents([{ quantity: "3", unit_price: "10.00", tax_rate: "15", discount_percent: "0" }], "0");
    expect(centsToDecimal(t.totalCents)).toBe("34.50");
  });
});
