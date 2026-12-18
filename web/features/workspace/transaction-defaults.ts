import type { Book } from "./branch-books";

// Defaults only: users can still choose other balanced account pairs.
export function transactionDefaultAccounts(
  bookType: Book,
  flowDirection: "in" | "out",
  activeAccounts: { id: string; name: string; type?: string; book_purpose?: string }[],
) {
  const defaults: { debit_account_id?: string; credit_account_id?: string } = {};
  const normType = (a: { type?: string }) => (a.type ?? "").toLowerCase();
  const byName = (needle: string, typeFilter?: string) =>
  activeAccounts.find(
    (a) =>
      (!typeFilter || normType(a) === typeFilter) &&
      a.name.toLowerCase().includes(needle),
  );
  const cashAcc =
  activeAccounts.find(a=>a.book_purpose==="cash") ??
  activeAccounts.find(
    (a) =>
      normType(a) === "asset" &&
      a.name.toLowerCase().includes("cash on hand"),
  ) ??
  activeAccounts.find(
    (a) =>
      normType(a) === "asset" &&
      a.name.toLowerCase().includes("cash") &&
      !a.name.toLowerCase().includes("petty") && !a.name.toLowerCase().includes("bank"),
  ) ??
  activeAccounts.find((a) => a.name.toLowerCase().includes("cash") && !a.name.toLowerCase().includes("petty") && !a.name.toLowerCase().includes("bank"));
  const pettyAcc = activeAccounts.find(a=>a.book_purpose==="petty_cash") ?? byName("petty", "asset") ?? byName("petty");
  const bankAcc = activeAccounts.find(a=>a.book_purpose==="bank") ?? byName("bank", "asset") ?? byName("bank");
  const arAcc = byName("receivable", "asset") ?? byName("receivable");
  const salesAcc =
  byName("sales", "income") ??
  byName("sales") ??
  activeAccounts.find((a) => normType(a) === "income" || normType(a) === "revenue");
  const expAcc = activeAccounts.find(
  (a) => normType(a) === "expense" || normType(a) === "cogs",
  );

  if (bookType === "sales") {
  if (arAcc) defaults.debit_account_id = arAcc.id;
  else if (cashAcc) defaults.debit_account_id = cashAcc.id;
  if (salesAcc) defaults.credit_account_id = salesAcc.id;
  } else if (bookType === "cash") {
  if (flowDirection === "in") {
    if (cashAcc) defaults.debit_account_id = cashAcc.id;
    if (salesAcc) defaults.credit_account_id = salesAcc.id;
  } else {
    if (expAcc) defaults.debit_account_id = expAcc.id;
    if (cashAcc) defaults.credit_account_id = cashAcc.id;
  }
  } else if (bookType === "petty_cash") {
  if (flowDirection === "out") {
    if (expAcc) defaults.debit_account_id = expAcc.id;
    if (pettyAcc) defaults.credit_account_id = pettyAcc.id;
  } else {
    if (pettyAcc) defaults.debit_account_id = pettyAcc.id;
    if (cashAcc) defaults.credit_account_id = cashAcc.id;
  }
  } else if (bookType === "bank") {
  if (flowDirection === "in") {
    if (bankAcc) defaults.debit_account_id = bankAcc.id;
    if (salesAcc) defaults.credit_account_id = salesAcc.id;
  } else {
    if (expAcc) defaults.debit_account_id = expAcc.id;
    if (bankAcc) defaults.credit_account_id = bankAcc.id;
  }
  }
  return defaults;
}
