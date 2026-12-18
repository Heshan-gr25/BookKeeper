import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { transactionDefaultAccounts } from "../features/workspace/transaction-defaults";
import { bookForPaymentMethod } from "../features/workspace/branch-books";

const accounts = [
  { id: "ar", name: "Accounts Receivable", type: "asset" },
  { id: "petty", name: "Petty Cash", type: "asset" },
  { id: "cash", name: "Cash on Hand", type: "asset" },
  { id: "bank", name: "Commercial Bank", type: "asset" },
  { id: "sales", name: "Sales", type: "income" },
  { id: "expense", name: "General Expenses", type: "expense" },
];

describe("dashboard transaction shortcuts", () => {
  const dashboard = readFileSync(new URL("../components/app-dashboard.tsx", import.meta.url), "utf8");

  it.each([
    ["Add an expense", "/transactions/new?book=cash&mode=payment&direction=out", "out", "expense", "cash"],
    ["Record cash sale", "/transactions/new?book=cash&mode=receipt", "in", "cash", "sales"],
  ] as const)("%s opens the correct book and account pair", (label, href, direction, debit, credit) => {
    const labelIndex = dashboard.indexOf(`<span>${label}</span>`);
    const button = dashboard.slice(dashboard.lastIndexOf("<button", labelIndex), labelIndex).match(/router\.push\("([^"]+)"\)/);
    expect(button?.[1]).toBe(href);
    expect(transactionDefaultAccounts("cash", direction, accounts)).toEqual({
      debit_account_id: debit,
      credit_account_id: credit,
    });
  });
});

describe("cashier payment method book routing", () => {
  it.each([
    ["cash", "in", "cash"],
    ["transfer", "in", "bank"],
    ["card", "in", "bank"],
    ["cheque", "in", "sales"],
    ["cheque", "out", "bank"],
  ] as const)("routes %s money %s to %s", (method, direction, book) => {
    expect(bookForPaymentMethod(method, direction)).toBe(book);
  });

  it("posts money-in transfer/card to the bank asset and sales account", () => {
    expect(transactionDefaultAccounts("bank", "in", accounts)).toEqual({
      debit_account_id: "bank",
      credit_account_id: "sales",
    });
  });

  it("does not treat a non-asset account named bank as a Bank Book account", () => {
    const nonAssetBankAccounts = [
      ...accounts.filter((account) => account.id !== "bank"),
      { id: "bank-liability", name: "Bank overdraft", type: "liability" },
    ];
    expect(transactionDefaultAccounts("bank", "in", nonAssetBankAccounts)).toEqual({
      credit_account_id: "sales",
    });
  });

  it("posts an incoming cheque sale to receivables and sales income", () => {
    expect(transactionDefaultAccounts("sales", "in", accounts)).toEqual({
      debit_account_id: "ar",
      credit_account_id: "sales",
    });
  });
});
