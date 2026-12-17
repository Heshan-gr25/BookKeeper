// Match the API's counter-entry contract; role names do not override revoked grants.
export function canEnterInvoices(permissions: readonly string[] | undefined): boolean {
  return permissions?.some((permission) =>
    ["sales:write", "journal:write", "cashbook:write", "invoices:payment"].includes(permission),
  ) ?? false;
}
