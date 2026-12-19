import { describe, expect, it, vi } from "vitest";
import {
  compareAmounts,
  draftNoticeKey,
  draftAmount,
  financialValue,
  reportRange,
  selectedBook,
  writableBooks,
  centsAdd,
  centsMultiply,
  centsSubtract,
  centsForTax,
  centsToDecimal,
  decimalToCents,
  taxPercentToBasisPoints,
} from "../features/workspace/branch-books";
import { listWorkspaceTransactions } from "../lib/api/workspace";
import { transactionDraftSchema } from "../lib/validation/schemas";
import type { AuthUser } from "../lib/api/types";

describe("branch books", () => {
  it("honors explicit counter book links and uses role defaults only without a book", () => {
    expect(selectedBook("cashier", "bank")).toBe("bank");
    expect(selectedBook("salesperson", "cash")).toBe("cash");
    expect(selectedBook("cashier")).toBe("cash");
    expect(selectedBook("salesperson")).toBe("sales");
    expect(selectedBook("viewer", "other")).toBe("");
    expect(writableBooks({ role: "viewer", permissions: ["reports:view"] } as AuthUser)).toEqual([]);
    expect(
      writableBooks({ role: "accountant", permissions: ["bank:reconcile"] } as AuthUser).map((b) => b.value),
    ).toEqual(["bank"]);
  });

  it("keeps zero separate from missing or invalid values", () => {
    expect(financialValue("0")).toBe("LKR 0.00");
    expect(financialValue("-18750")).toBe("LKR -18,750.00");
    expect(financialValue(undefined)).toBe("Unavailable");
    expect(financialValue(" ")).toBe("Unavailable");
    expect(financialValue("1234567890123456.78")).toBe("LKR 1,234,567,890,123,456.78");
  });

  it("preserves valid cents without rounding invalid amounts", () => {
    expect(draftAmount("9999999999999.99")).toBe("9999999999999.99");
    expect(draftAmount(".1")).toBe("0.10");
    for (const amount of [
      "",
      "-1",
      "1.234",
      "0.00",
      "10000000000000",
      "1e-3",
      "1e1000000",
      "1.21001",
      "NaN",
      "1,000",
      "Infinity",
      "1.2.3",
    ])
      expect(draftAmount(amount)).toBeNull();
  });

  it.each([
    ["100", "100.00"],
    ["0001.20", "1.20"],
    ["0.0100", "0.01"],
    [".5", "0.50"],
    ["1e6", "1000000.00"],
    ["120e-3", "0.12"],
    ["1.23E+2", "123.00"],
    ["999999999999999e-2", "9999999999999.99"],
    [" 0.10 ", "0.10"],
  ])("preserves exact supported input %s", (raw, expected) => {
    expect(draftAmount(raw)).toBe(expected);
  });

  it("sorts signed decimal values exactly on the loaded page", () => {
    const values = ["10", "0.90", "0.11", "-2.01", "-12", "9999999999999.98", "9999999999999.99", "0"];
    expect([...values].sort(compareAmounts)).toEqual([
      "-12",
      "-2.01",
      "0",
      "0.11",
      "0.90",
      "10",
      "9999999999999.98",
      "9999999999999.99",
    ]);
    expect(compareAmounts("0001.20", "1.2")).toBe(0);
  });

  it("offers only active branch books within effective write scope", () => {
    const available = (["cash", "bank", "sales", "petty_cash"] as const).map((book_type) => ({
      id: book_type,
      book_type,
      name: book_type,
      is_active: book_type !== "bank",
    }));
    const user = { role: "accountant", permissions: ["journal:write"] } as AuthUser;
    expect(writableBooks(user, available).map((b) => b.value)).toEqual(["cash", "sales", "petty_cash"]);
    expect(writableBooks({ ...user, role: "cashier" }, available).map((b) => b.value)).toEqual(["cash", "sales", "petty_cash"]);
    expect(writableBooks({ ...user, role: "salesperson" }, available).map((b) => b.value)).toEqual(["cash", "sales", "petty_cash"]);
    expect(writableBooks({ ...user, permissions: ["bank:reconcile"] }, available)).toEqual([]);
    expect(writableBooks(user, [])).toEqual([]);
  });

  it.each(["cashier", "salesperson"])("allows %s counter entry across active Cash, Sales and Bank books", (role) => {
    const user = { role, permissions: ["cashbook:write", "invoices:payment"] } as AuthUser;
    expect(writableBooks(user).map((book) => book.value)).toEqual(["cash", "sales", "bank"]);
    expect(writableBooks({ ...user, permissions: [] })).toEqual([]);
  });

  it("calculates invoice and journal totals as exact cent strings", () => {
    expect(decimalToCents("9999999999999.99")).toBe("999999999999999");
    expect(centsToDecimal("999999999999999")).toBe("9999999999999.99");
    expect(centsAdd("100", "25")).toBe("125");
    expect(centsSubtract("125", "25")).toBe("100");
    expect(centsMultiply("125", "3")).toBe("375");
    expect(centsForTax("10000", "1500")).toBe("1500");
    expect(centsForTax("1", "5000")).toBe("1");
    expect(taxPercentToBasisPoints("15.25")).toBe("1525");
  });

  it("keeps post-save feedback scoped to user, branch and book", () => {
    const user = { id: "u", tenant_id: "t" } as AuthUser;
    const key = draftNoticeKey(user, "bank");
    expect(key).not.toEqual(draftNoticeKey({ ...user, id: "v" }, "bank"));
    expect(key).not.toEqual(draftNoticeKey({ ...user, tenant_id: "other" }, "bank"));
    expect(key).not.toEqual(draftNoticeKey(user, "sales"));
  });

  it("rejects duplicate accounts and blank descriptions", () => {
    const input = {
      description: "Receipt",
      transaction_date: "2026-12-01",
      reference: "",
      debit_account_id: "a",
      credit_account_id: "b",
      amount: "12.00",
    };
    expect(transactionDraftSchema.safeParse(input).success).toBe(true);
    expect(transactionDraftSchema.safeParse({ ...input, credit_account_id: "a" }).success).toBe(false);
    expect(transactionDraftSchema.safeParse({ ...input, description: " " }).success).toBe(false);
  });

  it("uses calendar periods through the local date", () => {
    const today = new Date(2026, 1, 2);
    expect(reportRange("Last 6 months", today)).toEqual({ from: "2025-09-01", to: "2026-02-02" });
    expect(reportRange("Last 12 months", today)).toEqual({ from: "2025-03-01", to: "2026-02-02" });
    expect(reportRange("This year", today).from).toBe("2026-01-01");
    expect(reportRange("This month", today).from).toBe("2026-02-01");
  });

  it("sends the book alongside search, status and pagination", async () => {
    const fetcher = vi.fn(async (_url: string) => Response.json({ transactions: [] }));
    vi.stubGlobal("fetch", fetcher);
    try {
      await listWorkspaceTransactions("fixture", {
        book: "petty_cash",
        search: " A & B ",
        status: "draft",
        limit: 25,
        offset: 25,
      });
      const query = new URL(fetcher.mock.calls[0][0], "http://localhost").searchParams;
      expect(Object.fromEntries(query)).toEqual({
        book: "petty_cash",
        search: "A & B",
        status: "draft",
        limit: "25",
        offset: "25",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
