"use client";

import { useRef } from "react";
import { useForm } from "react-hook-form";
import { CheckCircle2, Wallet } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useDailyCashOpening, useDailyCashOpeningMutations } from "@/hooks/use-daily-opening-queries";
import { useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { dailyCashOpeningSchema } from "@/lib/validation/schemas";
import { financialValue } from "@/features/workspace/branch-books";
import { Button, Card, Input } from "@/components/ui/primitives";

export function DailyCashOpeningPanel({ date }: { date: string }) {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const query = useDailyCashOpening(accessToken, tenant?.id, date);
  const { submit } = useDailyCashOpeningMutations(accessToken, tenant?.id);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const canSubmit = user?.permissions?.some((permission) => ["cashbook:write", "journal:write", "period:close"].includes(permission)) ?? false;
  const { register, handleSubmit, setError, formState: { errors } } = useForm({ defaultValues: { counted_cash: "", notes: "" } });
  const saving = useRef(false);
  const data = query.data;
  const current = data?.current;
  const saved = current && current.status !== "rejected";
  const save = handleSubmit(async (values) => {
    if (saving.current) return;
    const parsed = dailyCashOpeningSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) setError(issue.path[0] === "notes" ? "notes" : "counted_cash", { message: issue.message });
      return;
    }
    saving.current = true;
    try { await submit.mutateAsync({ open_date: date, ...parsed.data }); }
    catch { /* The mutation error is shown below the form. */ }
    finally { saving.current = false; }
  });
  return (
    <Card id="day-opening" className="scroll-mt-6 space-y-3 !rounded-xl !p-5">
      {query.isPending ? <p role="status" className="text-sm text-[#61756a]">Loading opening cash...</p> : query.isError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm"><p>Opening cash could not be loaded.</p><Button onClick={() => query.refetch()}>Try again</Button></div> : data && <>
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
          <div className="flex items-start gap-3">
            <div className={`mt-0.5 rounded-lg p-2 ${saved ? "bg-emerald-50 text-emerald-800" : "bg-[#f0f5f2] text-[#61756a]"}`}>{saved ? <CheckCircle2 size={18} /> : <Wallet size={18} />}</div>
            <div><h2 className="text-sm font-semibold">{saved ? "Opening cash saved" : "Start with your opening cash"}</h2><p className="mt-1 max-w-xl text-xs leading-relaxed text-[#61756a]">{saved ? `Recorded at ${new Date(current.created_at).toLocaleTimeString("en-LK", { timeZone: "Asia/Colombo", hour: "2-digit", minute: "2-digit" })}. No approval needed.` : "Enter the business cash in the drawer before the day's transactions. No approval is needed."}</p></div>
          </div>
          {saved && <strong className="text-lg font-semibold tracking-tight tabular-nums">{financialValue(current.counted_cash)}</strong>}
        </div>
        {saved ? <>
          {current.notes && <p className="ml-0 whitespace-pre-wrap rounded-lg bg-[#f6f9f7] px-3 py-2 text-xs text-[#61756a] sm:ml-11">{current.notes}</p>}
          <details className="border-t border-[#edf2ef] pt-3 text-xs text-[#61756a]"><summary className="w-fit cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600">How this amount is used</summary><div className="mt-2 max-w-2xl space-y-2 leading-relaxed"><p>The starting cash is already owned by the business. It supplies this day's drawer calculation without adding income or changing the accounting ledger.</p><p>Accounting opening for reference: {financialValue(current.expected_cash)}. This can differ from the amount assigned to the drawer.</p></div></details>
        </> : <>
          {current?.status === "rejected" && <p className="text-sm text-amber-900">The previous opening was rejected. Enter the correct starting amount.</p>}
          {data.has_posted_movements && <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">Cash transactions are already posted for this date. Enter the amount held before those transactions, rather than the current total.</p>}
          {data.day_closed ? <p className="text-sm text-[#61756a]">This day already has a closing count. Its opening cannot be changed.</p> : canSubmit && access.canWrite ? <form onSubmit={save} className="space-y-3">
            <div className="grid items-end gap-3 md:grid-cols-[minmax(180px,1fr)_minmax(180px,1.5fr)_auto]">
              <label className="space-y-1.5 text-xs font-medium" htmlFor="opening-count">Opening cash (LKR)<Input id="opening-count" inputMode="decimal" placeholder="e.g. 5000.00" aria-invalid={Boolean(errors.counted_cash)} aria-describedby={errors.counted_cash ? "opening-count-error" : undefined} {...register("counted_cash")} /></label>
              <label className="space-y-1.5 text-xs font-medium" htmlFor="opening-notes">Handover note (optional)<Input id="opening-notes" placeholder="Anything to note about the opening?" aria-invalid={Boolean(errors.notes)} {...register("notes")} /></label>
              <Button type="submit" variant="primary" disabled={submit.isPending || date > colomboBusinessDate()}>{submit.isPending ? "Saving opening..." : "Save opening cash"}</Button>
            </div>
            {errors.counted_cash && <p id="opening-count-error" role="alert" className="text-xs text-red-700">{errors.counted_cash.message}</p>}
            {errors.notes && <p role="alert" className="text-xs text-red-700">{errors.notes.message}</p>}
          </form> : <p className="text-sm text-[#61756a]">{access.canWrite ? "Ask a cashier or accountant to record the opening cash." : getWorkspaceAccessMessage(access)}</p>}
        </>}
      </>}
      {submit.error && <p role="alert" className="text-sm text-red-700">{submit.error.message}</p>}
    </Card>
  );
}
