"use client";

import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Scale,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  approveDailyClose,
  getDailyCloseSummary,
  rejectDailyClose,
  submitDailyClose,
} from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { WorkspaceStatCard } from "@/components/branch/stat-card";
import { formatLKR } from "@/components/admin/admin-types";
import { DailyCashOpeningPanel } from "@/components/branch/daily-cash-opening";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { useDailyCashOpening } from "@/hooks/use-daily-opening-queries";

export default function DailyClosePage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const perms = user?.permissions ?? [];
  const canSubmit =
    perms.includes("cashbook:write") ||
    perms.includes("journal:write") ||
    perms.includes("period:close");
  const canApprove =
    perms.includes("journal:approve") || perms.includes("period:close");

  const [closeDate, setCloseDate] = useState(() =>
    colomboBusinessDate(),
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [countedCash, setCountedCash] = useState("");
  const [notes, setNotes] = useState("");
  const [showDenoms, setShowDenoms] = useState(false);
  const [denoms, setDenoms] = useState<Record<number, string>>({
    5000: "",
    2000: "",
    1000: "",
    500: "",
    100: "",
    50: "",
    20: "",
    10: "",
  });
  const [coins, setCoins] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const updateDenom = (face: number, qtyStr: string) => {
    const next = { ...denoms, [face]: qtyStr };
    setDenoms(next);
    const notesSum = Object.entries(next).reduce(
      (sum, [f, q]) => sum + Number(f) * (Number(q) || 0),
      0,
    );
    const total = notesSum + (Number(coins) || 0);
    setCountedCash(total.toFixed(2));
  };

  const updateCoins = (val: string) => {
    setCoins(val);
    const notesSum = Object.entries(denoms).reduce(
      (sum, [f, q]) => sum + Number(f) * (Number(q) || 0),
      0,
    );
    setCountedCash((notesSum + (Number(val) || 0)).toFixed(2));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const summaryQuery = useQuery({
    queryKey: ["workspace", "daily-close", tenant?.id, closeDate],
    queryFn: () => getDailyCloseSummary(accessToken!, closeDate),
    enabled: Boolean(accessToken),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      submitDailyClose(accessToken!, {
        close_date: closeDate,
        counted_cash: Number(countedCash || 0).toFixed(2),
        notes: notes.trim(),
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "daily-close"] });
      queryClient.invalidateQueries({ queryKey: ["workspace", "daily-opening"] });
      setModalOpen(false);
      setCountedCash("");
      setNotes("");
      setFeedback({
        kind: "ok",
        text:
          created.status === "closed"
            ? `Day-end close for ${created.close_date} completed and locked.`
            : `Day-end close submitted with variance — awaiting manager approval.`,
      });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not record day-end close.",
      }),
  });

  const approveMutation = useMutation({
    mutationFn: (closeId: string) => approveDailyClose(accessToken!, closeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "daily-close"] });
      queryClient.invalidateQueries({ queryKey: ["workspace", "daily-opening"] });
      setFeedback({ kind: "ok", text: "Day-end variance approved and closed." });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not approve variance.",
      }),
  });

  const rejectMutation = useMutation({
    mutationFn: (closeId: string) => rejectDailyClose(accessToken!, closeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "daily-close"] });
      queryClient.invalidateQueries({ queryKey: ["workspace", "daily-opening"] });
      setFeedback({ kind: "ok", text: "Day-end count rejected. Cashier can now recount and resubmit." });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not reject day-end count.",
      }),
  });

  const data = summaryQuery.data;
  const openingQuery = useDailyCashOpening(accessToken, tenant?.id, closeDate);
  const openingUnresolved = Boolean(openingQuery.data?.current && openingQuery.data.current.status !== "confirmed");
  const current = data?.current_close;
  const expectedNum = Number(data?.expected_cash ?? 0);
  const toleranceNum = Number(data?.tolerance_lkr ?? 500);
  const liveCountNum = countedCash.trim() === "" ? null : Number(countedCash);
  const liveVariance = liveCountNum === null || !Number.isFinite(liveCountNum) ? null : liveCountNum - expectedNum;
  const liveExceedsTolerance = liveVariance !== null && Math.abs(liveVariance) > toleranceNum;

  const currentVarNum = current ? Number(current.variance) : 0;
  const isClosed = current?.status === "closed";
  const isPending = current?.status === "pending_approval";

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5">
      <PageHeader
        title="Daily cash opening & close"
        subtitle="Reconcile physical cash drawer counts against posted Cash Book balances and close the day."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40 shrink-0">
              <Input
                type="date"
                aria-label="Closing date"
                value={closeDate}
                onChange={(e) => setCloseDate(e.target.value)}
              />
            </div>
            {canSubmit && !openingUnresolved && (!current || current.status === "rejected") && (
              <Button
                variant="primary"
                onClick={() => {
                  setCountedCash(data?.expected_cash ?? "0.00");
                  setModalOpen(true);
                }}
              >
                <CalendarCheck2 className="mr-1.5 h-4 w-4" />
                {current?.status === "rejected" ? "Recount & resubmit" : "Record day-end count"}
              </Button>
            )}
          </div>
        }
      />

      <DailyCashOpeningPanel key={closeDate} date={closeDate} />

      {feedback && (
        <Card
          className={`flex items-center justify-between gap-3 py-2.5 text-xs font-medium ${
            feedback.kind === "ok"
              ? "border-[#ccebd9] bg-[#e9f6ef] text-[#056b4b]"
              : "border-[#f3c6cc] bg-[#fdf2f4] text-[#a32035]"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded-md p-1 opacity-70 hover:opacity-100"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </Card>
      )}

      {(data?.unposted_count ?? 0) > 0 && (
        <Card className="flex items-center gap-2.5 border-[#fde68a] bg-[#fffbeb] py-2.5 text-xs font-medium text-[#92400e]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#d97706]" />
          <span>
            There {data?.unposted_count === 1 ? "is 1 unposted Cash Book entry" : `are ${data?.unposted_count} unposted Cash Book entries`} on {closeDate}. Post or approve pending entries before finalizing the day-end count.
          </span>
        </Card>
      )}

      {/* 4-Card KPI Row */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <WorkspaceStatCard
          icon={Wallet}
          iconTone="slate"
          label="Expected cash"
          value={formatLKR(data?.expected_cash ?? "0.00")}
          caption={`Open ${formatLKR(data?.opening_cash ?? "0.00")} · +${formatLKR(data?.cash_inflows ?? "0.00")} · -${formatLKR(data?.cash_outflows ?? "0.00")}`}
        />
        <WorkspaceStatCard
          icon={CalendarCheck2}
          iconTone="emerald"
          label="Counted cash"
          value={current ? formatLKR(current.counted_cash) : "Not counted"}
          mono={Boolean(current)}
          caption={current ? `Counted by ${current.closed_by_email || "staff"}` : `Tolerance: ±${formatLKR(data?.tolerance_lkr ?? "500.00")}`}
        />
        <WorkspaceStatCard
          icon={Scale}
          iconTone={
            !current
              ? "slate"
              : Math.abs(currentVarNum) <= toleranceNum
                ? "emerald"
                : "amber"
          }
          valueTone={
            !current
              ? "slate"
              : Math.abs(currentVarNum) <= toleranceNum
                ? "emerald"
                : "amber"
          }
          label="Variance"
          value={current ? formatLKR(current.variance) : "LKR 0.00"}
          caption={
            !current
              ? "Awaiting physical count"
              : Math.abs(currentVarNum) === 0
                ? "Exact match"
                : Math.abs(currentVarNum) <= toleranceNum
                  ? "Within branch tolerance"
                  : "Exceeds branch tolerance"
          }
        />
        <WorkspaceStatCard
          icon={isClosed ? CheckCircle2 : Clock}
          iconTone={isClosed ? "emerald" : isPending ? "amber" : "slate"}
          valueTone={isClosed ? "emerald" : isPending ? "amber" : "slate"}
          mono={false}
          label="Day status"
          value={isClosed ? "Closed" : isPending ? "Pending approval" : "Open"}
          caption={closeDate}
        />
      </section>

      {/* Recent Day-End Closings Table */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#eef3f0] pb-3">
          <div>
            <h2 className="text-sm font-bold text-[#16261e]">Recent day-end closings</h2>
            <p className="text-xs text-[#6b7d73]">
              Last 14 recorded cash drawer reconciliations for this branch.
            </p>
          </div>
        </div>

        {summaryQuery.isLoading ? (
          <div className="space-y-2 py-4">
            <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
            <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
          </div>
        ) : (data?.history ?? []).length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#dce5e0] bg-[#fbfdfb] px-6 py-12 text-center">
            <div className="mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-[#eaf6ef] text-[#07865e]">
              <CalendarCheck2 className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#16261e]">No day-end closings recorded yet</p>
            <p className="mt-1 max-w-sm text-xs text-[#6b7d73]">
              Count your physical cash drawer at the end of the day to lock today&apos;s Cash Book balance.
            </p>
            {canSubmit && (
              <div className="mt-5">
                <Button
                  variant="primary"
                  onClick={() => {
                    setCountedCash(data?.expected_cash ?? "0.00");
                    setModalOpen(true);
                  }}
                >
                  <CalendarCheck2 className="mr-1.5 h-4 w-4" />
                  Record day-end count
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Expected</th>
                  <th className="px-4 py-3 text-right">Counted</th>
                  <th className="px-4 py-3 text-right">Variance</th>
                  <th className="px-4 py-3">Notes</th>
                  <th className="px-4 py-3">Status</th>
                  {canApprove && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef3f0]">
                {(data?.history ?? []).map((row) => {
                  const rowClosed = row.status === "closed";
                  return (
                    <tr key={row.id} className="hover:bg-[#fafcfb]">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#16261e]">
                        {row.close_date}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#16261e]">
                        {formatLKR(row.expected_cash)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#16261e]">
                        {formatLKR(row.counted_cash)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums ${
                          Number(row.variance) === 0
                            ? "text-[#056b4b]"
                            : "text-[#d97706]"
                        }`}
                      >
                        {formatLKR(row.variance)}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-xs text-[#6b7d73]">
                        {row.notes || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                            rowClosed
                              ? "bg-[#e9f6ef] text-[#056b4b]"
                              : "bg-[#fef3c7] text-[#b45309]"
                          }`}
                        >
                          {row.status.replace(/_/g, " ")}
                        </span>
                      </td>
                      {canApprove && (
                        <td className="px-4 py-3 text-right">
                          {row.status === "pending_approval" ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={approveMutation.isPending || rejectMutation.isPending}
                                onClick={() => approveMutation.mutate(row.id)}
                                className="rounded-lg bg-[#07865e] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#056b4b]"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={approveMutation.isPending || rejectMutation.isPending}
                                onClick={() => rejectMutation.mutate(row.id)}
                                className="rounded-lg border border-[#f3c6cc] bg-white px-2.5 py-1 text-xs font-semibold text-[#a32035] hover:bg-[#fdf2f4]"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-[#94a39b]">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Centered Modal: Record Day-End Cash Count */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#16261e]/35 p-4 backdrop-blur-[2px]"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#e3ece7] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#eef3f0] px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
                  <CalendarCheck2 className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#16261e]">
                    Record day-end cash count
                  </h2>
                  <p className="text-xs text-[#6b7d73]">
                    Closing date: <span className="font-mono font-semibold">{closeDate}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-[#6b7d73] hover:bg-[#f5f8f6]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitMutation.mutate();
              }}
            >
              <div className="space-y-4 px-6 py-5">
                <div className="flex items-center justify-between rounded-xl border border-[#e3ece7] bg-[#f5f8f6] px-4 py-3">
                  <span className="text-xs font-medium text-[#5c6f64]">
                    System expected cash
                  </span>
                  <span className="font-mono text-sm font-bold text-[#16261e]">
                    {formatLKR(data?.expected_cash ?? "0.00")}
                  </span>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#4a5c53]">
                      Physical counted cash (LKR) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowDenoms((v) => !v)}
                      className="text-[11px] font-semibold text-[#056b4b] hover:underline"
                    >
                      {showDenoms ? "Hide note counter" : "Use LKR note counter"}
                    </button>
                  </div>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                    className="font-mono"
                  />
                </div>

                {showDenoms && (
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#e3ece7] bg-[#f8fbf9] p-3">
                    {[5000, 2000, 1000, 500, 100, 50, 20, 10].map((face) => (
                      <div key={face}>
                        <label className="mb-0.5 block font-mono text-[10px] font-semibold text-[#5c6f64]">
                          LKR {face}
                        </label>
                        <Input
                          type="number"
                          min="0"
                          placeholder="0"
                          value={denoms[face]}
                          onChange={(e) => updateDenom(face, e.target.value)}
                          className="h-8 font-mono text-xs"
                        />
                      </div>
                    ))}
                    <div>
                      <label className="mb-0.5 block font-mono text-[10px] font-semibold text-[#5c6f64]">
                        Coins (LKR)
                      </label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={coins}
                        onChange={(e) => updateCoins(e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                  </div>
                )}

                {liveVariance !== null && (
                  <div
                    className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                      liveExceedsTolerance
                        ? "border-[#fde68a] bg-[#fffbeb] text-[#92400e]"
                        : "border-[#ccebd9] bg-[#e9f6ef] text-[#056b4b]"
                    }`}
                  >
                    <span>
                      {liveExceedsTolerance
                        ? `Exceeds ±${formatLKR(data?.tolerance_lkr ?? "500.00")} tolerance (requires manager approval)`
                        : "Within tolerance (will close immediately)"}
                    </span>
                    <span className="font-mono">
                      {liveVariance >= 0 ? "+" : ""}
                      {formatLKR(liveVariance.toFixed(2))}
                    </span>
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Notes {liveExceedsTolerance ? "*" : "(optional)"}
                  </label>
                  <Input
                    required={liveExceedsTolerance}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      liveExceedsTolerance
                        ? "Explain the cash drawer variance for manager review..."
                        : "Optional denomination or shift handover notes..."
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#eef3f0] bg-[#f8faf9] px-6 py-3.5">
                <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={submitMutation.isPending}>
                  {submitMutation.isPending ? "Saving..." : "Submit day-end close"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
