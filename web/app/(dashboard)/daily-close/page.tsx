"use client";

import Link from "next/link";
import { useToast } from "@/components/ui/toast-provider";
import { CashLedgerReconciliation } from "@/components/branch/cash-ledger-reconciliation";
import { useState } from "react";
import { Check, CheckCircle2, Clock3, LockKeyhole, Wallet, AlertTriangle } from "lucide-react";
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
  const { notify } = useToast();
  const setNotice = (title: string) => { if (title) notify({ id: `daily-cash-${Date.now()}`, title, tone: "success" }); };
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
    <div className="mx-auto max-w-[1440px] space-y-4 pb-8 text-[#16261e]">
      <PageHeader kicker={null} title="Daily summary" subtitle="Track the drawer, record opening cash, and reconcile the day." actions={
        <div className="flex items-end gap-2">
          <label className="block space-y-1.5 text-xs font-medium text-[#61756a]" htmlFor="cash-business-date">Business date<Input id="cash-business-date" type="date" max={today} value={date} onChange={(event) => chooseDate(event.target.value)} className="w-44 !rounded-xl bg-white !shadow-none" /></label>
          {date !== today && <Button onClick={() => chooseDate(today)}>Today</Button>}
        </div>
      } />
      {isLoading ? <DailySummarySkeleton /> : failed || !data ? (
        <LoadError resource="daily cash summary" retry={() => { summary.refetch(); opening.refetch(); }} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 py-1 text-xs text-[#61756a]">
            <span className="flex items-center gap-2">{openingSaved ? <CheckCircle2 size={16} className="text-[#07865e]" /> : <Clock3 size={16} />}{openingSaved ? "Opening cash saved" : "Opening cash not entered"}</span>
            <span className="flex items-center gap-2"><Wallet size={16} />{data.cash_receipt_count + data.cash_payment_count} posted cash transactions</span>
            <span className={`ml-auto flex items-center gap-2 rounded-full bg-[#eef6f1] px-3 py-1.5 font-semibold ${state.tone === "review" ? "text-amber-800" : "text-[#056b4b]"}`}>{state.tone === "closed" ? <LockKeyhole size={15} /> : <span className={`h-2 w-2 rounded-full ${state.tone === "review" ? "bg-amber-500" : "bg-[#07865e]"}`} />}{state.label}</span>
          </div>
          {!access.canWrite && <p role="status" className="rounded-md border border-[#e4ebe7] bg-white px-4 py-3 text-sm text-[#61756a]">{getWorkspaceAccessMessage(access)}</p>}
          <Card className="overflow-hidden !rounded-xl !p-0">
            <dl className="grid grid-cols-2 divide-[#e4ebe7] sm:grid-cols-3 xl:grid-cols-5">
              <CashMetric label={openingSaved ? "Opening cash" : "Accounting opening"} amount={data.opening_cash} detail={openingSaved ? "Saved starting amount" : "No drawer opening saved"} />
              <CashMetric label="Cash received" amount={data.cash_inflows} detail={`${data.cash_receipt_count} posted receipts`} tone="positive" />
              <CashMetric label="Cash paid out" amount={data.cash_outflows} detail={`${data.cash_payment_count} posted payments`} />
              <CashMetric label={current?.status === "closed" ? "Expected at closing" : "Expected in drawer"} amount={data.expected_cash} detail="Opening + received - paid" tone="balance" />
              <CashMetric label="Petty cash" amount={data.petty_cash_balance} detail="Separate from the drawer" />
            </dl>
          </Card>
          {data.opening_source !== "drawer" && <p className="px-1 text-xs text-[#61756a]">{data.opening_source === "closed_snapshot" ? "Figures are saved with this day's closing count." : "Expected cash uses the accounting opening until a drawer opening is recorded."}</p>}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <DailyCashOpeningPanel key={date} date={date} />
            <Card className="flex min-w-0 flex-col gap-4 !rounded-xl !p-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3"><h2 className="flex items-center gap-2.5 text-sm font-semibold"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#edf6f1] text-[#07865e]"><LockKeyhole size={19} /></span>{state.tone === "closed" ? "Closing count" : state.tone === "review" && current?.status !== "rejected" ? "Review the count" : "Close the day"}</h2>{state.tone === "closed" && <CheckCircle2 size={20} className="text-[#07865e]" />}</div>
                {current ? <>
                  <dl className="space-y-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><dt className="text-[#61756a]">Cash counted</dt><dd className="font-semibold tabular-nums">{financialValue(current.counted_cash)}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-[#61756a]">Difference</dt><dd className="font-semibold tabular-nums">{financialValue(current.variance)}</dd></div></dl>
                  {current.notes && <p className="whitespace-pre-wrap rounded-md bg-[#f5f8f6] p-3 text-xs text-[#4a5c53]">{current.notes}</p>}
                  <p className="text-xs leading-relaxed text-[#61756a]">{current.status === "closed" ? "This count is saved and the day is closed." : current.status === "rejected" ? "The previous count needs a recount. Count the physical cash and enter the new total." : current.closed_by === user?.id ? "Your count is awaiting another authorized reviewer's approval." : "The count is outside the branch tolerance and needs review."}</p>
                </> : <p className="max-w-lg text-xs leading-5 text-[#61756a]">Count the physical cash in the drawer and compare it with the expected amount.</p>}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#edf2ef] pt-3">
                {state.action && canEnter && access.canWrite && <Button variant="primary" className="!rounded-lg" disabled={data.unposted_count > 0} onClick={() => setCounting(true)}><Wallet size={16} />{state.action}</Button>}
                {current?.status === "pending_approval" && canReview && access.canWrite && current.closed_by !== user?.id && <div className="flex flex-wrap gap-2"><Button variant="primary" disabled={review.isPending} onClick={() => reviewCount("approve")}><Check size={16} />Approve & close</Button><Button disabled={review.isPending} onClick={() => reviewCount("reject")}>Request recount</Button></div>}
                {!current && <p className="text-xs leading-relaxed text-[#61756a]">Review required for differences over {financialValue(data.tolerance_lkr)}.</p>}
                {review.error && <p role="alert" className="text-xs text-red-700">{review.error.message}</p>}
              </div>
            </Card>
          </div>
          {data.unposted_count > 0 && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><span className="flex items-start gap-2"><AlertTriangle size={17} className="mt-0.5 shrink-0" /><span>{data.unposted_count} cash {data.unposted_count === 1 ? "entry is" : "entries are"} not posted yet. Post or cancel these before closing; they aren't included in the drawer total.</span></span><Link className="text-xs font-semibold underline underline-offset-4" href="/transactions?book=cash">View cash entries</Link></div>}
          <CashLedgerReconciliation date={date} />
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

function CashMetric({ label, amount, detail, tone }: { label: string; amount: string; detail: string; tone?: "positive" | "balance" }) {
  return <div className={`min-w-0 border-b border-r border-[#edf2ef] px-5 py-4 ${tone === "balance" ? "bg-[#edf7f1]" : ""}`}>
    <dt className={`text-xs font-medium ${tone === "balance" ? "text-[#056b4b]" : "text-[#61756a]"}`}>{label}</dt>
    <dd className={`mt-2 break-words text-xl font-semibold tracking-tight tabular-nums ${tone ? "text-[#056b4b]" : "text-[#16261e]"}`}>{financialValue(amount)}</dd>
    <dd className="mt-1.5 text-xs text-[#61756a]">{detail}</dd>
  </div>;
}

function DailySummarySkeleton() {
  return <div role="status" aria-label="Loading daily cash summary" className="space-y-4 motion-safe:animate-pulse">
    <span className="sr-only">Loading opening cash and daily movements...</span>
    <div className="h-6 w-64 rounded bg-[#eaf0ec]" />
    <Card className="grid grid-cols-2 gap-4 !rounded-xl sm:grid-cols-5">{[0, 1, 2, 3, 4].map((item) => <div key={item} className="h-16 rounded bg-[#edf2ef]" />)}</Card>
    <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((item) => <Card key={item} className="!rounded-xl"><div className="h-24 rounded bg-[#f1f5f2]" /></Card>)}</div>
  </div>;
}
