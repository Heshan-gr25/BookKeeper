import { describe, expect, it } from "vitest";
import { canonicalChequeNumber, chequeNumberCaret, deleteChequeSeparator, formatChequeNumber } from "../lib/cheque-number";

describe("cheque number grouping", () => {
  it.each([["45345344534334", "4534 5344 5343 34"], ["000123", "0001 23"], ["1234", "1234"], ["12345", "1234 5"], ["", ""]])("formats %s in fours", (raw, display) => {
    expect(formatChequeNumber(raw)).toBe(display);
    expect(canonicalChequeNumber(display)).toBe(raw);
  });
  it("accepts pasted grouping without changing legacy references", () => {
    expect(canonicalChequeNumber("0001 2345\t6789")).toBe("000123456789");
    expect(formatChequeNumber("OLD-001 A")).toBe("OLD-001 A");
  });
  it("keeps the caret stable while editing and deletes through group separators", () => {
    expect(chequeNumberCaret(4)).toBe(4);
    expect(chequeNumberCaret(5)).toBe(6);
    expect(deleteChequeSeparator("1234 5678", 5, 5, "Backspace")).toEqual({ value: "1235678", caret: 3 });
    expect(deleteChequeSeparator("1234 5678", 4, 4, "Delete")).toEqual({ value: "1234678", caret: 4 });
    expect(deleteChequeSeparator("1234 5678", 3, 6, "Backspace")).toBeUndefined();
  });
});
