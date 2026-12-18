import { describe, expect, it } from "vitest";
import { computeInvoiceTotalsCents, centsToDecimal } from "../features/workspace/branch-books";

const noDiscount = { discount_type: "percent" as const, discount_percent: "0", discount_amount: "" };

describe("computeInvoiceTotalsCents", () => {
  it("taxes the discounted line net", () => {
    const t = computeInvoiceTotalsCents(
      [{ quantity: "2", unit_price: "100.00", tax_rate: "15", discount_type: "percent", discount_percent: "5", discount_amount: "" }],
      noDiscount,
    );
    expect(centsToDecimal(t.subtotalCents)).toBe("190.00");
    expect(centsToDecimal(t.discountCents)).toBe("10.00");
    expect(centsToDecimal(t.taxCents)).toBe("28.50");
    expect(centsToDecimal(t.totalCents)).toBe("218.50");
  });
  it("distributes the invoice discount with the last line absorbing residue", () => {
    const lines = ["100.00", "100.00", "100.00"].map((unit_price) => ({ quantity: "1", unit_price, tax_rate: "0", ...noDiscount }));
    const t = computeInvoiceTotalsCents(lines, { discount_type: "percent", discount_percent: "5", discount_amount: "" });
    expect(centsToDecimal(t.subtotalCents)).toBe("285.00");
    expect(t.lineDiscountCents.map(centsToDecimal)).toEqual(["5.00", "5.00", "5.00"]);
    expect(centsToDecimal(t.discountCents)).toBe("15.00");
  });
  it("matches today's output when no discount is entered", () => {
    const t = computeInvoiceTotalsCents([{ quantity: "3", unit_price: "10.00", tax_rate: "15", ...noDiscount }], noDiscount);
    expect(centsToDecimal(t.totalCents)).toBe("34.50");
  });
  it("applies a fixed LKR invoice discount across the lines", () => {
    const lines = ["100.00", "100.00", "100.00"].map((unit_price) => ({ quantity: "1", unit_price, tax_rate: "0", ...noDiscount }));
    const t = computeInvoiceTotalsCents(lines, { discount_type: "amount", discount_percent: "0", discount_amount: "15.00" });
    expect(centsToDecimal(t.subtotalCents)).toBe("285.00");
    expect(centsToDecimal(t.discountCents)).toBe("15.00");
    expect(t.lineDiscountCents.map(centsToDecimal)).toEqual(["5.00", "5.00", "5.00"]);
  });
  it("caps a fixed line discount at the line gross", () => {
    const t = computeInvoiceTotalsCents(
      [{ quantity: "1", unit_price: "100.00", tax_rate: "0", discount_type: "amount", discount_percent: "", discount_amount: "150.00" }],
      noDiscount,
    );
    expect(centsToDecimal(t.subtotalCents)).toBe("0.00");
    expect(centsToDecimal(t.discountCents)).toBe("100.00");
  });
});
