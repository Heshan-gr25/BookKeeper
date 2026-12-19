// Match the API's counter-entry contract; role names do not override revoked grants.
export function canEnterInvoices(permissions: readonly string[] | undefined): boolean {
  return permissions?.some((permission) =>
    ["sales:write", "journal:write", "cashbook:write", "invoices:payment"].includes(permission),
  ) ?? false;
}

/** Days past due for an open invoice, or 0. Dates are YYYY-MM-DD business dates. */
export function invoiceOverdueDays(status: string, dueDate: string, today: string): number {
  if (status !== "sent" && status !== "partial") return 0;
  const toDay = (value: string) => {
    const [y, m, d] = value.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86_400_000;
  };
  const days = toDay(today) - toDay(dueDate);
  return Number.isFinite(days) && days > 0 ? days : 0;
}
