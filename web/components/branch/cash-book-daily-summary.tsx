"use client";

import Link from "next/link";
import { CashLedgerReconciliation } from "@/components/branch/cash-ledger-reconciliation";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useDailyCloseSummary } from "@/hooks/use-daily-close-queries";
import { Card, Input, LoadError } from "@/components/ui/primitives";
import { financialValue } from "@/features/workspace/branch-books";
import { colomboBusinessDate } from "@/lib/cash-opening";

export function CashBookDailySummary() {
  const { accessToken, tenant, user } = useWorkspaceSession();
  const today = colomboBusinessDate();
  const [date, setDate] = useState(today);
  const query = useDailyCloseSummary(accessToken, tenant?.id ?? user?.tenant_id, date);
  const data = query.data;
  return <Card className="space-y-4 !rounded-xl">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-sm font-semibold">Daily cash balance</h2><p className="mt-1 text-xs text-[#61756a]">Opening cash + posted receipts − posted payments.</p></div>
      <div className="flex flex-wrap items-center gap-3">{user?.permissions?.includes("journal:write") && <Link href="/daily-close#day-opening" className="text-xs font-semibold text-[#056b4b] hover:underline">Enter opening cash</Link>}
        <label className="flex items-center gap-2 text-xs text-[#61756a]" htmlFor="cash-book-balance-date">Balance date<Input id="cash-book-balance-date" type="date" value={date} max={today} className="w-40" onChange={(event) => { const next = event.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(next) && next <= today) setDate(next); }} /></label>
        <Link href="/daily-close" className="inline-flex items-center gap-1 text-xs font-semibold text-[#056b4b] hover:underline">Opening & closing<ArrowRight size={14} /></Link>
      </div>
    </div>
    <CashLedgerReconciliation date={date} />
    {query.isError ? <LoadError resource="daily cash balance" retry={() => void query.refetch()} /> : query.isPending ? <div role="status" aria-label="Loading daily cash balance" className="grid grid-cols-2 gap-3 motion-safe:animate-pulse sm:grid-cols-4">{[0, 1, 2, 3].map((item) => <div key={item} className="h-16 rounded-lg bg-[#edf2ef]" />)}</div> : data ? <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Opening cash", amount: data.opening_cash },
          { label: "Cash received", amount: data.cash_inflows },
          { label: "Cash paid out", amount: data.cash_outflows },
          { label: data.opening_source === "closed_snapshot" ? "Expected at closing" : "Expected cash", amount: data.expected_cash, featured: true },
        ].map(({ label, amount, featured }) => <div key={label} className={`min-w-0 rounded-lg px-4 py-3 ${featured ? "bg-[#edf7f1] text-[#056b4b]" : "bg-[#f8faf9]"}`}><dt className="text-xs text-[#61756a]">{label}</dt><dd className="mt-2 break-words text-lg font-semibold tabular-nums">{financialValue(amount)}</dd></div>)}
      </dl>
      <p className="text-xs leading-5 text-[#61756a]">{data.opening_source === "closed_snapshot" ? "Saved closing figures for this date." : data.opening_source === "drawer" ? "Uses the saved opening cash for this date. The opening is a count, not a new receipt." : "No drawer opening is saved for this date; the accounting opening is used."} The transaction list below is separate from this daily balance and follows its own filters.</p>
    </> : null}
  </Card>;
}
