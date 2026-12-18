"use client";
import { colomboBusinessDate } from "@/lib/cash-opening";

import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Landmark,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  getBankReconciliation,
  getDailyCloseSummary,
  getGovernancePolicy,
  listWorkspaceJournals,
  upsertGovernancePolicy,
} from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { WorkspaceStatCard } from "@/components/branch/stat-card";

export default function MonthEndClosePage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const canLockPeriod =
    user?.role === "product_owner" ||
    user?.role === "firm_admin" ||
    user?.role === "business_owner";

  const [lockDate, setLockDate] = useState(() => {
    const d = new Date(`${colomboBusinessDate()}T00:00:00Z`);
    const lastDayPrevMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
    return lastDayPrevMonth.toISOString().slice(0, 10);
  });
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const policyQ = useQuery({
    queryKey: ["workspace", "governance-policy", tenant?.id],
    queryFn: () => getGovernancePolicy(accessToken!),
    enabled: Boolean(accessToken),
  });

  const pendingJournalsQ = useQuery({
    queryKey: ["workspace", "month-end", "pending-journals", tenant?.id],
    queryFn: () => listWorkspaceJournals(accessToken!, { limit: 100, offset: 0, status: "pending_approval" }),
    enabled: Boolean(accessToken),
  });

  const reconQ = useQuery({
    queryKey: ["workspace", "month-end", "reconciliation", tenant?.id],
    queryFn: () => getBankReconciliation(accessToken!),
    enabled: Boolean(accessToken),
  });

  const dailyCloseQ = useQuery({
    queryKey: ["workspace", "month-end", "daily-close", tenant?.id],
    queryFn: () => getDailyCloseSummary(accessToken!),
    enabled: Boolean(accessToken),
  });

  const lockMutation = useMutation({
    mutationFn: async () => {
      const current = policyQ.data;
      if (!current) throw new Error("Governance policy not loaded yet.");
      return upsertGovernancePolicy(accessToken!, {
        ...current,
        period_lock_date: lockDate,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "governance-policy"] });
      setFeedback({
        kind: "ok",
        text: `Accounting period locked through ${lockDate}. Backdated entries are now blocked.`,
      });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not update period lock date.",
      }),
  });

  const pendingJournalsCount = pendingJournalsQ.data?.journals?.length ?? 0;
  const unmatchedBankCount = reconQ.data?.unmatched_count ?? 0;
  const unpostedCashCount = dailyCloseQ.data?.unposted_count ?? 0;
  const currentLock = policyQ.data?.period_lock_date || "Not locked";

  const checklist = [
    {
      label: "All pending journal entries reviewed",
      ok: pendingJournalsCount === 0,
      detail:
        pendingJournalsCount === 0
          ? "0 entries awaiting approval"
          : `${pendingJournalsCount} journal(s) pending approval`,
      href: "/approvals",
      cta: "Open Approval queue",
    },
    {
      label: "Bank statement lines reconciled",
      ok: unmatchedBankCount === 0,
      detail:
        unmatchedBankCount === 0
          ? "All imported bank lines matched"
          : `${unmatchedBankCount} unmatched statement line(s)`,
      href: "/reconciliation",
      cta: "Open Bank reconciliation",
    },
    {
      label: "Cash Book drafts posted before close",
      ok: unpostedCashCount === 0,
      detail:
        unpostedCashCount === 0
          ? "No unposted Cash Book drafts today"
          : `${unpostedCashCount} unposted Cash Book draft(s)`,
      href: "/daily-close",
      cta: "Open Day-end close",
    },
  ];

  const allChecksPassed = checklist.every((c) => c.ok);

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5">
      <PageHeader
        title="Month-end close"
        subtitle="Verify pre-close accounting checks and lock the branch period to prevent backdated edits."
      />

      {feedback && (
        <Card
          className={
            feedback.kind === "ok"
              ? "border-[#ccebd9] bg-[#e9f6ef] py-2.5 text-xs font-medium text-[#056b4b]"
              : "border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]"
          }
        >
          {feedback.text}
        </Card>
      )}

      {/* 3-Card KPI Stat Row */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <WorkspaceStatCard
          icon={Lock}
          iconTone="slate"
          label="Current period lock"
          value={currentLock}
          caption="Entries on or before this date are blocked"
        />
        <WorkspaceStatCard
          icon={allChecksPassed ? CheckCircle2 : AlertTriangle}
          iconTone={allChecksPassed ? "emerald" : "amber"}
          valueTone={allChecksPassed ? "emerald" : "amber"}
          mono={false}
          label="Pre-close readiness"
          value={allChecksPassed ? "Ready to close" : "Action required"}
          caption={`${checklist.filter((c) => c.ok).length} of ${checklist.length} checks passed`}
        />
        <WorkspaceStatCard
          icon={Landmark}
          iconTone="emerald"
          label="Unmatched bank items"
          value={unmatchedBankCount}
          caption="Bank reconciliation status"
        />
      </section>

      {/* Pre-Close Checklist */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#eef3f0] pb-3">
          <div>
            <h2 className="text-sm font-bold text-[#16261e]">Pre-close verification checklist</h2>
            <p className="text-xs text-[#6b7d73]">
              Confirm all operational items are settled before advancing the period lock date.
            </p>
          </div>
          <ShieldCheck className="h-5 w-5 text-[#07865e]" />
        </div>

        <div className="divide-y divide-[#eef3f0]">
          {checklist.map((item) => (
            <div key={item.label} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <div className="flex items-start gap-3">
                {item.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#07865e]" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#d97706]" />
                )}
                <div>
                  <p className="text-xs font-semibold text-[#16261e]">{item.label}</p>
                  <p className="text-[11px] text-[#6b7d73]">{item.detail}</p>
                </div>
              </div>
              <Link href={item.href}>
                <Button variant="secondary" size="sm">
                  {item.cta}
                </Button>
              </Link>
            </div>
          ))}
        </div>
      </Card>

      {/* Period Lock Control */}
      <Card className="space-y-4">
        <div>
          <h2 className="text-sm font-bold text-[#16261e]">Advance period lock date</h2>
          <p className="text-xs text-[#6b7d73]">
            Locking a period blocks new or edited journals, transactions, and supplier bills dated on or before the lock date.
          </p>
        </div>

        {canLockPeriod ? (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-48">
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Lock through date
              </label>
              <Input
                type="date"
                value={lockDate}
                onChange={(e) => setLockDate(e.target.value)}
              />
            </div>
            <Button
              variant="primary"
              disabled={lockMutation.isPending || !lockDate}
              onClick={() => lockMutation.mutate()}
            >
              <CalendarClock className="mr-1.5 h-4 w-4" />
              {lockMutation.isPending ? "Locking..." : "Lock accounting period"}
            </Button>
          </div>
        ) : (
          <p className="rounded-xl border border-[#e3ece7] bg-[#f8fbf9] px-4 py-3 text-xs text-[#5c6f64]">
            Period lock dates are controlled at the Business Owner / Firm Admin level. To request a period lock change for this branch, submit a request from{" "}
            <Link href="/permissions" className="font-semibold text-[#056b4b] underline">
              Role capabilities
            </Link>
            .
          </p>
        )}
      </Card>
    </div>
  );
}
