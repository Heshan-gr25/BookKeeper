"use client";

import { useForm } from "react-hook-form";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useDailyCashOpening, useDailyCashOpeningMutations } from "@/hooks/use-daily-opening-queries";
import { useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";
import { cashOpeningDifference, colomboBusinessDate } from "@/lib/cash-opening";
import { dailyCashOpeningSchema } from "@/lib/validation/schemas";
import { financialValue } from "@/features/workspace/branch-books";
import { Button, Card, Input, StatusBadge } from "@/components/ui/primitives";

export function DailyCashOpeningPanel({ date }: { date: string }) {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const query = useDailyCashOpening(accessToken, tenant?.id, date);
  const { submit, review } = useDailyCashOpeningMutations(accessToken, tenant?.id);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const permissions = user?.permissions ?? [];
  const canSubmit = permissions.some((p) => ["cashbook:write", "journal:write", "period:close"].includes(p));
  const canReview = permissions.some((p) => ["journal:approve", "period:close"].includes(p));
  const { register, watch, handleSubmit, setError, formState: { errors } } = useForm({ defaultValues: { counted_cash: "", notes: "" } });
  const data = query.data;
  const current = data?.current;
  const difference = cashOpeningDifference(watch("counted_cash"), data?.expected_cash ?? "");
  const busy = submit.isPending || review.isPending;
  const error = submit.error ?? review.error;
  const recordOpening = handleSubmit(async (values) => {
    const parsed = dailyCashOpeningSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] === "notes" ? "notes" : "counted_cash";
        setError(field, { message: issue.message });
      }
      return;
    }
    if (difference !== null && difference !== "0.00" && !parsed.data.notes) {
      setError("notes", { message: "Explain the difference from the recorded opening balance" });
      return;
    }
    await submit.mutateAsync({ open_date: date, ...parsed.data }).catch(() => undefined);
  });

  return (
    <Card id="day-opening" className="scroll-mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Start day · Opening cash</h2>
          <p className="mt-1 text-sm text-[#61756a]">Enter the physical cash held at the start of {date}. The amount may vary each day.</p>
        </div>
        {current && <StatusBadge status={current.status} />}
      </div>
      {query.isPending ? <p role="status">Loading opening cash…</p> : query.isError ? (
        <div role="alert" className="space-y-2"><p>Could not load opening cash.</p><Button onClick={() => query.refetch()}>Try again</Button></div>
      ) : data && (
        <>
          <dl className="grid gap-3 sm:grid-cols-3">
            <div><dt className="text-xs text-[#61756a]">Recorded opening balance</dt><dd className="mt-1 font-semibold">{financialValue(current?.expected_cash ?? data.expected_cash)}</dd></div>
            <div><dt className="text-xs text-[#61756a]">Physical opening count</dt><dd className="mt-1 font-semibold">{current ? financialValue(current.counted_cash) : "Not entered"}</dd></div>
            <div><dt className="text-xs text-[#61756a]">Opening difference</dt><dd className="mt-1 font-semibold">{current ? financialValue(current.variance) : "—"}</dd></div>
          </dl>
          <p className="text-xs text-[#61756a]">This count does not change the ledger. Record cash added or removed as a transfer or funding transaction. Day-end expected cash continues to use posted balances.</p>
          {data.has_posted_movements && !current && <p role="status" className="text-sm text-amber-800">Transactions have already been posted for this date. Enter the cash held before those transactions, rather than the current drawer total.</p>}
          {current && (
            <div className="space-y-1 text-sm">
              {current.notes && <p className="whitespace-pre-wrap">{current.notes}</p>}
              <p className="text-xs text-[#61756a]">Recorded {new Date(current.created_at).toLocaleString("en-LK", { timeZone: "Asia/Colombo" })}</p>
              {current.status === "pending_approval" && <p className="text-amber-800">The opening difference is awaiting manager review before day-end closing. Approval acknowledges the count; a ledger adjustment remains a separate journal.</p>}
              {current.status === "rejected" && <p className="text-amber-800">Opening count rejected. Recount and submit again before closing the day.</p>}
              {current.status === "confirmed" && <p className="text-emerald-800">Opening count confirmed and locked.</p>}
            </div>
          )}
          {!access.canWrite && <p role="status" className="text-sm">{getWorkspaceAccessMessage(access)}</p>}
          {data.day_closed && <p className="text-sm">The day is closed or awaiting closing approval. Opening changes are locked.</p>}
          {canSubmit && access.canWrite && !data.day_closed && (!current || current.status === "rejected") && (
            <form onSubmit={recordOpening} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-sm font-medium" htmlFor="opening-count">Opening cash in hand (LKR)
                  <Input id="opening-count" inputMode="decimal" placeholder="0.00" aria-invalid={Boolean(errors.counted_cash)} aria-describedby={errors.counted_cash ? "opening-count-error" : undefined} {...register("counted_cash")} />
                  {errors.counted_cash && <span id="opening-count-error" role="alert" className="block text-xs text-red-700">{errors.counted_cash.message}</span>}
                </label>
                <label className="space-y-1 text-sm font-medium" htmlFor="opening-notes">Explanation / notes
                  <Input id="opening-notes" placeholder="Required when the count differs" aria-invalid={Boolean(errors.notes)} aria-describedby={errors.notes ? "opening-notes-error" : undefined} {...register("notes")} />
                  {errors.notes && <span id="opening-notes-error" role="alert" className="block text-xs text-red-700">{errors.notes.message}</span>}
                </label>
              </div>
              {difference !== null && <p className="text-sm" aria-live="polite">Difference from recorded opening: {financialValue(difference)}{difference !== "0.00" ? " · Manager review required" : ""}</p>}
              <Button type="submit" variant="primary" disabled={busy || date > colomboBusinessDate()}>{submit.isPending ? "Saving…" : current ? "Submit recount" : "Start day"}</Button>
            </form>
          )}
          {canReview && access.canWrite && !data.day_closed && current?.status === "pending_approval" && current.opened_by !== user?.id && (
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => review.mutate({ id: current.id, decision: "approve" })}>Approve count</Button>
              <Button disabled={busy} onClick={() => review.mutate({ id: current.id, decision: "reject" })}>Request recount</Button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error.message}</p>}
    </Card>
  );
}
