import { describe, expect, it } from "vitest";
import { invoiceCollectionSchema } from "../lib/validation/schemas";

const base = { payment_date: "2026-01-01", notes: "" };

describe("split-tender invoice collections", () => {
  it("accepts a split whose tenders sum to the amount", () => {
    const result = invoiceCollectionSchema.safeParse({
      ...base,
      amount: "100.00",
      reference: "",
      tenders: [
        { payment_method: "cash", amount: "60.00", reference: "" },
        { payment_method: "card", amount: "40.00", reference: "POS 4242" },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects a split whose tenders do not sum to the amount", () => {
    const result = invoiceCollectionSchema.safeParse({
      ...base,
      amount: "100.00",
      reference: "",
      tenders: [
        { payment_method: "cash", amount: "60.00", reference: "" },
        { payment_method: "card", amount: "30.00", reference: "" },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects a split with a non-positive or over-precise tender amount", () => {
    for (const amount of ["0", "0.00", "1.001"]) {
      const result = invoiceCollectionSchema.safeParse({
        ...base,
        amount: "100.00",
        reference: "",
        tenders: [
          { payment_method: "cash", amount, reference: "" },
          { payment_method: "card", amount: "100.00", reference: "" },
        ],
      });
      expect(result.success).toBe(false);
    }
  });

  it("requires a payment method when no tenders are given", () => {
    expect(invoiceCollectionSchema.safeParse({ ...base, amount: "50.00", reference: "" }).success).toBe(false);
  });

  it("still accepts a legacy single-method collection", () => {
    expect(
      invoiceCollectionSchema.safeParse({ ...base, amount: "50.00", payment_method: "cash", reference: "" }).success
    ).toBe(true);
  });
});
