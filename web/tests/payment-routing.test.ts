import { describe, expect, it } from "vitest";
import { bookForPaymentMethod, isBankAsset } from "../features/workspace/payment-routing";

describe("payment method routing", () => {
  it.each(["in", "out"] as const)("preserves %s direction across cashless methods", (direction) => {
    expect(bookForPaymentMethod("transfer", direction)).toEqual({ book: "bank", direction });
    expect(bookForPaymentMethod("card", direction)).toEqual({ book: "bank", direction });
    expect(bookForPaymentMethod("cash", direction)).toEqual({ book: "cash", direction });
  });
  it("does not create a cheque sale", () => {
    expect(bookForPaymentMethod("cheque", "in")).toBeNull();
    expect(bookForPaymentMethod("cheque", "out")).toEqual({ book: "bank", direction: "out" });
  });
  it("uses account purpose, not display names", () => {
    expect(isBankAsset({type:"asset",book_purpose:"bank",name:"Current account"})).toBe(true);
    expect(isBankAsset({type:"asset",book_purpose:"cash",name:"Bank deposit cash"})).toBe(false);
    expect(isBankAsset({type:"liability",book_purpose:"bank",name:"Bank"})).toBe(false);
  });
});
