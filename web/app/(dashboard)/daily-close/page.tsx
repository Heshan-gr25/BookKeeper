"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Check, CheckCircle2, Clock3, LockKeyhole, Minus, Plus, Wallet, AlertTriangle, X } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useDailyCloseSummary, useDailyCloseMutations } from "@/hooks/use-daily-close-queries";
import { useDailyCashOpening } from "@/hooks/use-daily-opening-queries";
import { useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { Button, Card, Input, PageHeader, LoadError } from "@/components/ui/primitives";
import { DailyCashOpeningPanel } from "@/components/branch/daily-cash-opening";
import { DailyCloseDialog } from "@/components/branch/daily-close-dialog";
import { DailyCloseHistory } from "@/components/branch/daily-close-history";
import { cashDayState } from "@/features/workspace/daily-cash-summary";
import { financialValue } from "@/features/workspace/branch-books";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";

export default function DailyClosePage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const today = colomboBusinessDate();
  const [date, setDate] = useState(today);
  const [counting, setCounting] = useState(false);
  const [notice, setNotice] = useState("");
  const permissions = user?.permissions ?? [];
  const canEnter = permissions.some((permission) => ["cashbook:write", "journal:write", "period:close"].includes(permission));
  const canReview = permissions.some((permission) => ["journal:approve", "period:close"].includes(permission));
  const summary = useDailyCloseSummary(accessToken, tenant?.id, date);
  const opening = useDailyCashOpening(accessToken, tenant?.id, date);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const { submit, review } = useDailyCloseMutations(accessToken);
  const data = summary.data;
  const current = data?.current_close;
  const state = cashDayState(current);
  const isLoading = summary.isPending || opening.isPending;
  const failed = summary.isError || opening.isError;
  const openingSaved = Boolean(opening.data?.current && opening.data.current.status !== "rejected");
  const chooseDate = (next: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || next > today) return;
    setDate(next);
    setCounting(false);
    setNotice("");
  };
  const reviewCount = async (decision: "approve" | "reject") => {
    if (!current) return;
    try {
      await review.mutateAsync({ id: current.id, decision });
      setNotice(decision === "approve" ? "Cash count approved. The day is closed." : "A recount was requested. The cashier can enter a new count.");
    } catch { /* The mutation error is displayed beside its action. */ }
  };

  return (
    <div className="mx-auto max-w-screen-xl space-y-5 pb-8 text-[#16261e]">
      <PageHeader kicker={null} title="Daily summary" subtitle="Your opening cash, today's movements, and the final drawer count." actions={
        <div className="flex items-end gap-2">
          <label className="block space-y-1.5 text-xs font-medium text-[#61756a]" htmlFor="cash-business-date">Business date<Input id="cash-business-date" type="date" max={today} value={date} onChange={(event) => chooseDate(event.target.value)} className="w-40 bg-white" /></label>
          {date !== today && <Button onClick={() => chooseDate(today)}>Today</Button>}
        </div>
      } />
      {notice && <div role="status" className="flex items-center justify-between gap-3 rounded-md border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"><span className="flex items-center gap-2"><CheckCircle2 size={17} />{notice}</span><Button variant="ghost" size="sm" aria-label="Dismiss notice" onClick={() => setNotice("")}><X size={16} /></Button></div>}
      {isLoading ? <DailySummarySkeleton /> : failed || !data ? (
        <LoadError resource="daily cash summary" retry={() => { summary.refetch(); opening.refetch(); }} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-[#e4ebe7] py-3 text-xs text-[#61756a]">
            <span className="flex items-center gap-2">{openingSaved ? <CheckCircle2 size={16} className="text-[#07865e]" /> : <Clock3 size={16} />}{openingSaved ? "Opening cash saved" : "Opening cash not entered"}</span>
            <span className="flex items-center gap-2"><Wallet size={16} />{data.cash_receipt_count + data.cash_payment_count} posted cash transactions</span>
            <span className={`ml-auto flex items-center gap-2 font-semibold ${state.tone === "review" ? "text-amber-800" : "text-[#056b4b]"}`}>{state.tone === "closed" ? <LockKeyhole size={15} /> : <span className={`h-2 w-2 rounded-full ${state.tone === "review" ? "bg-amber-500" : "bg-[#07865e]"}`} />}{state.label}</span>
          </div>
          {!access.canWrite && <p role="status" className="rounded-md border border-[#e4ebe7] bg-white px-4 py-3 text-sm text-[#61756a]">{getWorkspaceAccessMessage(access)}</p>}
          <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
            <Card className="flex min-w-0 flex-col justify-between overflow-hidden p-0">
              <div className="space-y-3 px-6 pb-6 pt-6 sm:px-7">
                <div className="flex items-center gap-2 text-sm font-medium text-[#4a5c53]"><Wallet size={17} />{current?.status === "closed" || current?.status === "pending_approval" ? "Expected at closing" : "Expected in the drawer"}</div>
                <p className="break-words text-3xl font-semibold tracking-tight tabular-nums sm:text-[38px]" aria-live="polite">{financialValue(data.expected_cash)}</p>
                <p className="text-xs text-[#61756a]">{data.opening_source === "closed_snapshot" ? "Saved with this day's closing count." : openingSaved ? "Starting cash plus posted receipts, minus posted payments." : "No drawer opening was recorded. This estimate uses the accounting opening balance."}</p>
              </div>
              <dl className="grid grid-cols-1 divide-y divide-[#e4ebe7] border-t border-[#e4ebe7] bg-[#f8fbf9] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="min-w-0 px-6 py-4"><dt className="flex items-center gap-2 text-xs text-[#61756a]"><Wallet size={14} />{openingSaved ? "Opening cash" : "Accounting opening"}</dt><dd className="mt-2 break-words text-base font-semibold tabular-nums">{financialValue(data.opening_cash)}</dd></div>
                <div className="min-w-0 px-6 py-4"><dt className="flex items-center gap-2 text-xs text-[#61756a]"><Plus size={14} />Receipts</dt><dd className="mt-2 break-words text-base font-semibold tabular-nums text-[#056b4b]">{financialValue(data.cash_inflows)}</dd></div>
                <div className="min-w-0 px-6 py-4"><dt className="flex items-center gap-2 text-xs text-[#61756a]"><Minus size={14} />Payments</dt><dd className="mt-2 break-words text-base font-semibold tabular-nums">{financialValue(data.cash_outflows)}</dd></div>
              </dl>
            </Card>
            <Card className="flex min-w-0 flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">{state.tone === "closed" ? "Closing count" : state.tone === "review" && current?.status !== "rejected" ? "Review the count" : "Close the day"}</h2>{state.tone === "closed" && <CheckCircle2 size={20} className="text-[#07865e]" />}</div>
                {current ? <>
                  <dl className="space-y-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><dt className="text-[#61756a]">Cash counted</dt><dd className="font-semibold tabular-nums">{financialValue(current.counted_cash)}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-[#61756a]">Difference</dt><dd className="font-semibold tabular-nums">{financialValue(current.variance)}</dd></div></dl>
                  {current.notes && <p className="whitespace-pre-wrap rounded-md bg-[#f5f8f6] p-3 text-xs text-[#4a5c53]">{current.notes}</p>}
                  <p className="text-xs leading-relaxed text-[#61756a]">{current.status === "closed" ? "This count is saved and the day is closed." : current.status === "rejected" ? "The previous count needs a recount. Count the physical cash and enter the new total." : current.closed_by === user?.id ? "Your count is awaiting another authorized reviewer's approval." : "The count is outside the branch tolerance and needs review."}</p>
                </> : <p className="max-w-sm text-sm leading-relaxed text-[#61756a]">At the end of the day, count the notes and coins in the drawer. We'll compare your count with the expected amount.</p>}
              </div>
              <div className="space-y-3">
                {state.action && canEnter && access.canWrite && <Button variant="primary" className="w-full" onClick={() => setCounting(true)}><Wallet size={16} />{state.action}</Button>}
                {current?.status === "pending_approval" && canReview && access.canWrite && current.closed_by !== user?.id && <div className="flex flex-wrap gap-2"><Button variant="primary" disabled={review.isPending} onClick={() => reviewCount("approve")}><Check size={16} />Approve & close</Button><Button disabled={review.isPending} onClick={() => reviewCount("reject")}>Request recount</Button></div>}
                {!current && <p className="text-xs leading-relaxed text-[#61756a]">Differences over {financialValue(data.tolerance_lkr)} need manager review. Opening cash never needs approval.</p>}
                {review.error && <p role="alert" className="text-xs text-red-700">{review.error.message}</p>}
              </div>
            </Card>
          </div>
          <DailyCashOpeningPanel key={date} date={date} />
          {data.unposted_count > 0 && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><span className="flex items-start gap-2"><AlertTriangle size={17} className="mt-0.5 shrink-0" /><span>{data.unposted_count} cash {data.unposted_count === 1 ? "entry is" : "entries are"} not posted yet. Check these before closing; they aren't included in the drawer total.</span></span><Link className="text-xs font-semibold underline underline-offset-4" href="/transactions?book=cash">View cash entries</Link></div>}
          <div className="flex flex-wrap gap-x-6 gap-y-2 px-1 text-xs text-[#61756a]"><span className="flex items-center gap-1.5"><ArrowDownLeft size={14} />{data.cash_receipt_count} cash receipts</span><span className="flex items-center gap-1.5"><ArrowUpRight size={14} />{data.cash_payment_count} cash payments</span><span className="sm:ml-auto">Petty cash is tracked separately: {financialValue(data.petty_cash_balance)}</span></div>
          <DailyCloseHistory rows={data.history} onSelectDate={chooseDate} />
          {counting && <DailyCloseDialog key={date} summary={data} pending={submit.isPending} onClose={() => setCounting(false)} onSave={async (values) => {
            const result = await submit.mutateAsync(values);
            setCounting(false);
            setNotice(result.status === "closed" ? "Cash count saved. The day is closed." : "Cash count saved and sent for manager review.");
          }} />}
        </>
      )}
    </div>
  );
}

function DailySummarySkeleton() {
  return <div role="status" aria-label="Loading daily cash summary" className="space-y-5 motion-safe:animate-pulse">
    <span className="sr-only">Loading opening cash and daily movements...</span>
    <div className="h-10 rounded-md bg-[#eaf0ec]" />
    <div className="grid gap-5 lg:grid-cols-[1.7fr_1fr]"><Card className="space-y-6 py-7"><div className="h-4 w-40 rounded bg-[#edf2ef]" /><div className="h-10 w-56 max-w-full rounded bg-[#e4ece7]" /><div className="h-16 rounded bg-[#f1f5f2]" /></Card><Card className="space-y-5 py-7"><div className="h-5 w-28 rounded bg-[#edf2ef]" /><div className="h-14 rounded bg-[#f1f5f2]" /><div className="h-10 rounded bg-[#e4ece7]" /></Card></div>
    <Card><div className="h-16 rounded bg-[#f1f5f2]" /></Card>
  </div>;
}
