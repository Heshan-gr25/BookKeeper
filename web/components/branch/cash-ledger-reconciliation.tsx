"use client";

import Link from "next/link";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useDailyCashOpening } from "@/hooks/use-daily-opening-queries";
import { useDailyCloseSummary } from "@/hooks/use-daily-close-queries";
import { accountingCashBalance } from "@/features/workspace/daily-cash-summary";
import { financialValue } from "@/features/workspace/branch-books";
import { cashOpeningDifference } from "@/lib/cash-opening";

export function CashLedgerReconciliation({ date }: { date: string }) {
  const { accessToken, tenant, user } = useWorkspaceSession();
  const opening = useDailyCashOpening(accessToken, tenant?.id, date);
  const summary = useDailyCloseSummary(accessToken, tenant?.id, date);
  if (!opening.data?.current || opening.data.current.status === "rejected" || !summary.data || summary.data.opening_source === "closed_snapshot") return null;
  const ledger = opening.data.ledger_cash_balance ?? accountingCashBalance(opening.data.expected_cash, summary.data.cash_inflows, summary.data.cash_outflows);
  const difference = ledger === null ? null : cashOpeningDifference(summary.data.expected_cash, ledger);
  if (difference === null || difference === "0.00") return null;
  return <details className="rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3 text-xs text-[#654b20]"><summary className="cursor-pointer font-semibold">Cash reconciliation needed: drawer {financialValue(summary.data.expected_cash)}; accounting cash {financialValue(ledger)}</summary><div className="mt-2 max-w-3xl space-y-2 leading-5"><p>The daily count differs from accounting cash by {financialValue(difference)}. Reports use accounting entries, not physical counts. Check existing drafts and posted entries before recording missing opening business cash or a transfer.</p><p>Initial business cash already included in the morning count belongs before that count. A transfer during the day is a cash movement after the opening count.</p>{user?.permissions?.includes("journal:write") ? <Link href="/cash-funding" className="inline-block font-semibold underline underline-offset-2">Record missing funding or transfer</Link> : <p>Ask an accountant to review the source of this cash.</p>}</div></details>;
}
