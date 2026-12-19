import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { transactionDefaultAccounts } from "../features/workspace/transaction-defaults";

const accounts = [
  { id: "ar", name: "Accounts Receivable", type: "asset" },
  { id: "petty", name: "Petty Cash", type: "asset" },
  { id: "cash", name: "Cash on Hand", type: "asset" },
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
