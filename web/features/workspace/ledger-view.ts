import { compareAmounts } from "./branch-books";
import type { ApprovalRequestItem } from "@/lib/api/types";

export function approvalPage(items: ApprovalRequestItem[], state: string, search: string, offset: number) {
  const term = search.trim().toLowerCase();
  const filtered = items.filter(item =>
    (state === "all" || state === item.state) &&
    (!term || item.entity_id.toLowerCase().includes(term) || item.summary?.toLowerCase().includes(term))
  );
  const limit = 20;
  const total = filtered.length;
  const start = Math.min(offset, Math.max(0, Math.ceil(total / limit) - 1) * limit);
  return {
    filtered,
    rows: filtered.slice(start, start + limit),
    page: { limit, total, offset: start, has_more: start + limit < total },
  };
}

// DataTable sorts text. Supply numeric ranks for the displayed decimal strings.
export function rankLedgerRows<T>(rows: T[], amount: (row: T) => string) {
  const values = [...new Set(rows.map(amount))].sort(compareAmounts);
  const ranks = new Map(values.map((value, index) => [value, index]));
  return rows.map(row => ({ ...row, amountRank: ranks.get(amount(row)) }));
}
