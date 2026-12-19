"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, skipToken } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileBarChart,
  FileText,
  Landmark,
  Receipt,
  Scale,
  ScrollText,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  getARAgingReport,
  getBalanceSheetReport,
  getBankReconciliation,
  getProfitAndLossReport,
  listWorkspaceAuditLogs,
  listWorkspaceInvoices,
  listWorkspaceJournals,
  type DailyCloseSummaryResponse,
  type TrialBalanceReport,
} from "@/lib/api/workspace";
import { useWorkspaceApprovals } from "@/hooks/use-workspace-queries";
import { financialValue } from "@/features/workspace/branch-books";
import { Card, StatusBadge } from "@/components/ui/primitives";
import { formatDateTime } from "@/components/admin/admin-types";
import type { UserRole } from "@/features/workspace/dashboard-config";

function parseMoney(value?: string | number | null): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function daysOverdue(dueDate?: string): number {
  if (!dueDate) return 0;
  const due = new Date(`${dueDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(due.getTime())) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.max(0, Math.floor((today.getTime() - due.getTime()) / 86_400_000));
}

function monthKey(dateStr?: string): string | null {
  if (!dateStr || dateStr.length < 7) return null;
  return dateStr.slice(0, 7);
}

function lastSixMonths(): Array<{ key: string; label: string }> {
  const now = new Date();
  const labels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const result: Array<{ key: string; label: string }> = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    result.push({ key, label: labels[d.getMonth()] });
  }
  return result;
}

function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function monthStartISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
}

export interface RoleDashboardWidgetsProps {
  role: UserRole;
  accessToken: string | null;
  tenantId?: string;
  permissions?: string[];
  pendingCheques?: string;
  dailyClose?: DailyCloseSummaryResponse;
  trialBalance?: TrialBalanceReport;
}

export function RoleDashboardWidgets(props: RoleDashboardWidgetsProps) {
  const { role } = props;
  if (role === "Branch Admin") {
    return <BranchAdminWidgets {...props} />;
  }
  if (role === "Accountant") {
    return <AccountantWidgets {...props} />;
  }
  if (role === "Cashier") {
    return <CashierWidgets {...props} />;
  }
  if (role === "Salesperson") {
    return <SalespersonWidgets {...props} />;
  }
  if (role === "Viewer") {
    return <ViewerWidgets {...props} />;
  }
  return null;
}

function BranchAdminWidgets({
  accessToken,
  tenantId,
  permissions = [],
  pendingCheques,
  dailyClose,
}: RoleDashboardWidgetsProps) {
  const canReports = permissions.includes("reports:view");
  const canApprove = permissions.includes("journal:approve");
  const canBank = permissions.includes("bank:write") || canReports;

  const approvalsQ = useWorkspaceApprovals(canApprove ? accessToken : null, canApprove);
  const arAgingQ = useQuery({
    queryKey: ["workspace", "dashboard", "ar-aging", tenantId],
    queryFn: accessToken && canReports ? () => getARAgingReport(accessToken) : skipToken,
    staleTime: 60_000,
  });
  const bankReconQ = useQuery({
    queryKey: ["workspace", "dashboard", "bank-recon", tenantId],
    queryFn: accessToken && canBank ? () => getBankReconciliation(accessToken) : skipToken,
    staleTime: 60_000,
  });
  const journalsQ = useQuery({
    queryKey: ["workspace", "dashboard", "journals-drafts", tenantId],
    queryFn: accessToken ? () => listWorkspaceJournals(accessToken, { limit: 100 }) : skipToken,
    staleTime: 60_000,
  });

  const pendingApprovalsCount = (approvalsQ.data?.approvals ?? []).filter(
    (item) => item.state === "pending_approval"
  ).length;
  const overdueAmount = arAgingQ.data?.total_overdue ?? "0.00";
  const overdueCustomers = (arAgingQ.data?.customers ?? []).filter(
    (c) =>
      parseMoney(c.days_1_30) +
        parseMoney(c.days_31_60) +
        parseMoney(c.days_61_90) +
        parseMoney(c.days_90_plus) >
      0
  );
  const closeStatus = dailyClose?.current_close?.status ?? "open";
  const unpostedCount =
    dailyClose?.unposted_count ??
    (journalsQ.data?.journals ?? []).filter((j) =>
      ["draft", "pending_approval", "approved"].includes(j.state)
    ).length;
  const unmatchedBank = bankReconQ.data?.unmatched_count ?? 0;

  const agingBuckets = [
    {
      label: "Current",
      value: parseMoney(arAgingQ.data?.total_current),
      color: "bg-[#07865e]",
    },
    {
      label: "1–30 days",
      value: (arAgingQ.data?.customers ?? []).reduce((s, c) => s + parseMoney(c.days_1_30), 0),
      color: "bg-[#d97706]",
    },
    {
      label: "31–60 days",
      value: (arAgingQ.data?.customers ?? []).reduce((s, c) => s + parseMoney(c.days_31_60), 0),
      color: "bg-[#ea580c]",
    },
    {
      label: "60+ days",
      value: (arAgingQ.data?.customers ?? []).reduce(
        (s, c) => s + parseMoney(c.days_61_90) + parseMoney(c.days_90_plus),
        0
      ),
      color: "bg-[#b91c1c]",
    },
  ];
  const agingTotal = Math.max(
    1,
    agingBuckets.reduce((sum, b) => sum + b.value, 0)
  );

  const readinessChecks = [
    {
      label: "All journals posted",
      detail: unpostedCount === 0 ? "No draft or pending entries" : `${unpostedCount} unposted entries`,
      ok: unpostedCount === 0,
      href: "/journals",
    },
    {
      label: "Bank statement matched",
      detail:
        bankReconQ.isError
          ? "Check Bank Reconciliation"
          : unmatchedBank === 0
            ? "All bank lines matched"
            : `${unmatchedBank} unmatched statement lines`,
      ok: !bankReconQ.isError && unmatchedBank === 0,
      href: "/reconciliation",
    },
    {
      label: "Daily cash close",
      detail:
        closeStatus === "closed"
          ? "Today’s register is closed"
          : closeStatus === "pending_approval"
            ? "Waiting for daily close approval"
            : "Today’s register is still open",
      ok: closeStatus === "closed",
      href: "/daily-close",
    },
    {
      label: "Pending approvals cleared",
      detail:
        pendingApprovalsCount === 0
          ? "Approval queue is clear"
          : `${pendingApprovalsCount} items awaiting review`,
      ok: pendingApprovalsCount === 0,
      href: "/approvals",
    },
  ];
  const completedChecks = readinessChecks.filter((c) => c.ok).length;

  return (
    <section className="mt-5 space-y-4" aria-label="Branch operational insights">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          href="/approvals"
          className="group flex items-center justify-between rounded-xl border border-[#e6ede8] bg-white px-4 py-3 transition hover:border-[#07865e]/40 hover:shadow-sm"
        >
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7d73]">
              Pending approvals
            </p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-[#16261e]">
              {approvalsQ.isPending ? "…" : pendingApprovalsCount}
            </p>
          </div>
          <span
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
              pendingApprovalsCount > 0 ? "bg-[#fef3c7] text-[#b45309]" : "bg-[#e9f6ef] text-[#07865e]"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
          </span>
        </Link>

        <Link
          href="/invoices"
          className="group flex items-center justify-between rounded-xl border border-[#e6ede8] bg-white px-4 py-3 transition hover:border-[#07865e]/40 hover:shadow-sm"
        >
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7d73]">
              Overdue invoices
            </p>
            <p className="mt-0.5 truncate text-lg font-bold tabular-nums text-[#16261e]">
              {arAgingQ.isPending ? "…" : financialValue(overdueAmount)}
            </p>
          </div>
          <span
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
              parseMoney(overdueAmount) > 0 ? "bg-[#fee2e2] text-[#b91c1c]" : "bg-[#e9f6ef] text-[#07865e]"
            }`}
          >
            <AlertTriangle className="h-4 w-4" />
          </span>
        </Link>

        <Link
          href="/cheques"
          className="group flex items-center justify-between rounded-xl border border-[#e6ede8] bg-white px-4 py-3 transition hover:border-[#07865e]/40 hover:shadow-sm"
        >
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7d73]">
              Pending cheques
            </p>
            <p className="mt-0.5 truncate text-lg font-bold tabular-nums text-[#16261e]">
              {financialValue(pendingCheques ?? "0.00")}
            </p>
          </div>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eef2ff] text-[#4f46e5]">
            <Receipt className="h-4 w-4" />
          </span>
        </Link>

        <Link
          href="/daily-close"
          className="group flex items-center justify-between rounded-xl border border-[#e6ede8] bg-white px-4 py-3 transition hover:border-[#07865e]/40 hover:shadow-sm"
        >
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7d73]">
              Today’s daily close
            </p>
            <div className="mt-1">
              <StatusBadge status={closeStatus} />
            </div>
          </div>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e9f6ef] text-[#07865e]">
            <CalendarClock className="h-4 w-4" />
          </span>
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
                RECEIVABLES AGING
              </p>
              <h3 className="text-base font-semibold text-[#16261e]">Customer balances by age</h3>
            </div>
            <Link
              href="/reports"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
            >
              Full report <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {arAgingQ.isPending ? (
            <p className="text-xs text-[#6b7d73]">Loading receivables aging…</p>
          ) : arAgingQ.isError ? (
            <p className="text-xs text-[#6b7d73]">Receivables aging unavailable right now.</p>
          ) : (
            <>
              <div className="space-y-2.5">
                {agingBuckets.map((bucket) => {
                  const pct = Math.min(100, Math.round((bucket.value / agingTotal) * 100));
                  return (
                    <div key={bucket.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#34443a]">{bucket.label}</span>
                        <span className="font-mono font-semibold tabular-nums text-[#16261e]">
                          {financialValue(bucket.value.toFixed(2))}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#eef3f0]">
                        <div
                          className={`h-full rounded-full transition-all ${bucket.color}`}
                          style={{ width: `${bucket.value > 0 ? Math.max(4, pct) : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              {overdueCustomers.length > 0 && (
                <div className="border-t border-[#eef3f0] pt-3">
                  <p className="mb-1.5 text-[11px] font-semibold text-[#6b7d73]">
                    Top overdue customers ({overdueCustomers.length})
                  </p>
                  <ul className="space-y-1.5 text-xs">
                    {overdueCustomers.slice(0, 3).map((c) => (
                      <li key={c.customer_id} className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-[#16261e]">{c.customer_name}</span>
                        <span className="shrink-0 font-mono font-semibold tabular-nums text-[#b91c1c]">
                          {financialValue(c.total_outstanding)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
                PERIOD CLOSE
              </p>
              <h3 className="text-base font-semibold text-[#16261e]">
                Month-end readiness ({completedChecks}/{readinessChecks.length})
              </h3>
            </div>
            <Link
              href="/month-end-close"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
            >
              Open checklist <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <ul className="divide-y divide-[#eff4f1]">
            {readinessChecks.map((check) => (
              <li key={check.label} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {check.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#07865e]" />
                  ) : (
                    <Clock className="h-4 w-4 shrink-0 text-[#d97706]" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#16261e]">{check.label}</p>
                    <p className="truncate text-[11px] text-[#6b7d73]">{check.detail}</p>
                  </div>
                </div>
                <Link
                  href={check.href}
                  className="shrink-0 text-xs font-semibold text-[#07865e] hover:underline"
                >
                  Review
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </section>
  );
}

function AccountantWidgets({
  accessToken,
  tenantId,
  permissions = [],
  trialBalance,
}: RoleDashboardWidgetsProps) {
  const canAudit = permissions.includes("audit:view");
  const canBank = permissions.includes("bank:write") || permissions.includes("reports:view");

  const journalsQ = useQuery({
    queryKey: ["workspace", "dashboard", "accountant-journals", tenantId],
    queryFn: accessToken ? () => listWorkspaceJournals(accessToken, { limit: 100 }) : skipToken,
    staleTime: 30_000,
  });
  const bankReconQ = useQuery({
    queryKey: ["workspace", "dashboard", "accountant-bank-recon", tenantId],
    queryFn: accessToken && canBank ? () => getBankReconciliation(accessToken) : skipToken,
    staleTime: 60_000,
  });
  const auditQ = useQuery({
    queryKey: ["workspace", "dashboard", "accountant-audit", tenantId],
    queryFn: accessToken && canAudit ? () => listWorkspaceAuditLogs(accessToken, { limit: 5 }) : skipToken,
    staleTime: 60_000,
  });

  const journals = journalsQ.data?.journals ?? [];
  const draftCount = journals.filter((j) => j.state === "draft").length;
  const pendingCount = journals.filter((j) => j.state === "pending_approval").length;
  const approvedCount = journals.filter((j) => j.state === "approved").length;
  const actionJournals = journals.filter((j) =>
    ["draft", "pending_approval", "approved"].includes(j.state)
  );

  return (
    <section className="mt-5 space-y-4" aria-label="Accountant work queue">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
                JOURNAL WORKFLOW
              </p>
              <h3 className="text-base font-semibold text-[#16261e]">Journal entry queue</h3>
            </div>
            <Link
              href="/approvals"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
            >
              Open queue <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <Link
              href="/journals"
              className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3 transition hover:border-[#07865e]/40"
            >
              <p className="text-[11px] font-medium text-[#6b7d73]">Drafts</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#16261e]">
                {journalsQ.isPending ? "…" : draftCount}
              </p>
            </Link>
            <Link
              href="/approvals"
              className="rounded-xl border border-[#fde68a] bg-[#fffbeb] p-3 transition hover:border-[#d97706]"
            >
              <p className="text-[11px] font-medium text-[#92400e]">Pending review</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#92400e]">
                {journalsQ.isPending ? "…" : pendingCount}
              </p>
            </Link>
            <Link
              href="/journals"
              className="rounded-xl border border-[#d1fae5] bg-[#ecfdf5] p-3 transition hover:border-[#07865e]"
            >
              <p className="text-[11px] font-medium text-[#065f46]">Ready to post</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#065f46]">
                {journalsQ.isPending ? "…" : approvedCount}
              </p>
            </Link>
          </div>

          {actionJournals.length > 0 ? (
            <ul className="divide-y divide-[#eff4f1]">
              {actionJournals.slice(0, 4).map((j) => (
                <li key={j.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#16261e]">
                      {j.reference} · {j.description}
                    </p>
                    <p className="text-[11px] text-[#6b7d73]">
                      {j.entry_date} · {financialValue(j.amount)}
                    </p>
                  </div>
                  <StatusBadge status={j.state} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[#6b7d73]">All recent journal entries are posted.</p>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
                RECONCILIATION & INTEGRITY
              </p>
              <h3 className="text-base font-semibold text-[#16261e]">Bank & ledger health</h3>
            </div>
            <Link
              href="/reconciliation"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
            >
              Reconcile <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <div className="flex items-center justify-between text-xs text-[#6b7d73]">
                <span>Unmatched bank lines</span>
                <Landmark className="h-4 w-4 text-[#07865e]" />
              </div>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#16261e]">
                {bankReconQ.isPending ? "…" : bankReconQ.isError ? "—" : bankReconQ.data?.unmatched_count ?? 0}
              </p>
              <p className="mt-0.5 text-[11px] text-[#6b7d73]">
                {bankReconQ.data ? `${bankReconQ.data.matched_count} matched` : "Bank statement"}
              </p>
            </div>

            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <div className="flex items-center justify-between text-xs text-[#6b7d73]">
                <span>Trial balance</span>
                <Scale className="h-4 w-4 text-[#07865e]" />
              </div>
              <p className="mt-1 text-sm font-bold text-[#07865e]">
                {trialBalance ? (trialBalance.balanced ? "Σ Dr = Σ Cr ✓" : "Out of balance") : "Loading…"}
              </p>
              <p className="mt-0.5 truncate font-mono text-[11px] text-[#6b7d73]">
                {trialBalance ? financialValue(trialBalance.total_debits) : "Posted GL check"}
              </p>
            </div>
          </div>

          {canAudit && (
            <div className="border-t border-[#eff4f1] pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16261e]">
                  <ScrollText className="h-3.5 w-3.5 text-[#07865e]" />
                  Recent branch audit trail
                </span>
              </div>
              {auditQ.isPending ? (
                <p className="text-xs text-[#6b7d73]">Loading audit events…</p>
              ) : (auditQ.data?.audit_logs ?? []).length === 0 ? (
                <p className="text-xs text-[#6b7d73]">No audit events recorded yet.</p>
              ) : (
                <ul className="divide-y divide-[#eff4f1]">
                  {(auditQ.data?.audit_logs ?? []).slice(0, 4).map((log) => (
                    <li key={log.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                      <span className="truncate text-[#34443a]">
                        <strong>{log.action}</strong> {log.resource_type} · {log.actor_email || "system"}
                      </span>
                      <span className="shrink-0 text-[11px] text-[#6b7d73]">
                        {formatDateTime(log.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      </div>
    </section>
  );
}

function CashierWidgets({ dailyClose }: RoleDashboardWidgetsProps) {
  const status = dailyClose?.current_close?.status ?? "open";
  const opening = dailyClose?.opening_cash ?? "0.00";
  const inflows = dailyClose?.cash_inflows ?? "0.00";
  const outflows = dailyClose?.cash_outflows ?? "0.00";
  const expected = dailyClose?.expected_cash ?? "0.00";

  return (
    <section className="mt-5" aria-label="Daily cash drawer equation">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
              DAILY CASH DRAWER
            </p>
            <h3 className="text-base font-semibold text-[#16261e]">
              Opening + Receipts − Payments = Expected Drawer
            </h3>
          </div>
          <div className="flex items-center gap-2.5">
            <StatusBadge status={status} />
            <Link
              href="/daily-close"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#07865e] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#056b4b]"
            >
              {status === "closed" ? "View daily close" : "Close cash day"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
            <p className="text-[11px] font-medium text-[#6b7d73]">Opening float</p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#16261e]">
              {financialValue(opening)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#6b7d73]">
              {dailyClose?.opening_source === "drawer"
                ? "Verified drawer opening"
                : dailyClose?.opening_source === "closed_snapshot"
                  ? "Carried from last close"
                  : "Ledger opening balance"}
            </p>
          </div>

          <div className="rounded-xl border border-[#d1fae5] bg-[#ecfdf5]/60 p-3">
            <p className="text-[11px] font-medium text-[#065f46]">+ Cash receipts</p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#065f46]">
              {financialValue(inflows)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#065f46]/80">
              {dailyClose?.cash_receipt_count ?? 0} receipts today
            </p>
          </div>

          <div className="rounded-xl border border-[#fed7aa] bg-[#fff7ed]/70 p-3">
            <p className="text-[11px] font-medium text-[#9a3412]">− Cash payments</p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#9a3412]">
              {financialValue(outflows)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#9a3412]/80">
              {dailyClose?.cash_payment_count ?? 0} payments today
            </p>
          </div>

          <div className="rounded-xl border border-[#07865e]/30 bg-[#e9f6ef] p-3">
            <p className="text-[11px] font-semibold text-[#056b4b]">= Expected drawer</p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#056b4b]">
              {financialValue(expected)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#056b4b]/80">
              {dailyClose?.unposted_count
                ? `${dailyClose.unposted_count} unposted items`
                : "Ready for physical count"}
            </p>
          </div>
        </div>
      </Card>
    </section>
  );
}

function SalespersonWidgets({ accessToken, tenantId }: RoleDashboardWidgetsProps) {
  const router = useRouter();
  const invoicesQ = useQuery({
    queryKey: ["workspace", "dashboard", "salesperson-invoices", tenantId],
    queryFn: accessToken ? () => listWorkspaceInvoices(accessToken, { limit: 100 }) : skipToken,
    staleTime: 30_000,
  });

  const invoices = invoicesQ.data?.invoices ?? [];
  const overdueInvoices = invoices
    .filter((inv) => {
      const outstanding = parseMoney(inv.outstanding);
      return outstanding > 0 && inv.status !== "cancelled" && daysOverdue(inv.due_date) > 0;
    })
    .sort((a, b) => daysOverdue(b.due_date) - daysOverdue(a.due_date));

  const months = lastSixMonths();
  const monthlySeries = months.map((m) => {
    const matching = invoices.filter(
      (inv) => inv.status !== "cancelled" && monthKey(inv.invoice_date) === m.key
    );
    const billed = matching.reduce((sum, inv) => sum + parseMoney(inv.total_amount), 0);
    const collected = matching.reduce((sum, inv) => sum + parseMoney(inv.paid_amount), 0);
    return { ...m, billed, collected };
  });
  const maxMonthVal = Math.max(
    1,
    ...monthlySeries.flatMap((m) => [m.billed, m.collected])
  );

  return (
    <section className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2" aria-label="Sales insights">
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
              SALES TREND
            </p>
            <h3 className="text-base font-semibold text-[#16261e]">
              Billed vs. collected (6 months)
            </h3>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[#6b7d73]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#07865e]" /> Billed
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#0ea5e9]" /> Collected
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-4">
          <div className="grid h-40 grid-cols-6 items-end gap-2 border-b border-[#e2eae5] pb-2">
            {monthlySeries.map((m) => {
              const billedPct = m.billed > 0 ? Math.max(6, Math.round((m.billed / maxMonthVal) * 100)) : 3;
              const collectedPct =
                m.collected > 0 ? Math.max(6, Math.round((m.collected / maxMonthVal) * 100)) : 3;
              return (
                <div key={m.key} className="flex h-full items-end justify-center gap-1">
                  <div
                    title={`${m.label} billed: ${financialValue(m.billed.toFixed(2))}`}
                    style={{ height: `${billedPct}%` }}
                    className="w-3.5 rounded-t bg-[#07865e] transition-all"
                  />
                  <div
                    title={`${m.label} collected: ${financialValue(m.collected.toFixed(2))}`}
                    style={{ height: `${collectedPct}%` }}
                    className="w-3.5 rounded-t bg-[#0ea5e9] transition-all"
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-6 text-center text-[11px] font-medium text-[#6b7d73]">
            {monthlySeries.map((m) => (
              <span key={m.key}>{m.label}</span>
            ))}
          </div>
        </div>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
              FOLLOW-UP QUEUE
            </p>
            <h3 className="text-base font-semibold text-[#16261e]">
              Overdue customer invoices ({overdueInvoices.length})
            </h3>
          </div>
          <Link
            href="/invoices"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
          >
            All invoices <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {invoicesQ.isPending ? (
          <p className="text-xs text-[#6b7d73]">Loading overdue invoices…</p>
        ) : overdueInvoices.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#d1fae5] bg-[#ecfdf5]/60 p-3 text-xs text-[#065f46]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>No overdue invoices right now.</span>
          </div>
        ) : (
          <ul className="divide-y divide-[#eff4f1]">
            {overdueInvoices.slice(0, 5).map((inv) => {
              const overdue = daysOverdue(inv.due_date);
              return (
                <li key={inv.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#16261e]">
                      {inv.invoice_number} · {inv.customer_name}
                    </p>
                    <p className="text-[11px] text-[#b91c1c]">
                      {overdue} {overdue === 1 ? "day" : "days"} overdue · Due {inv.due_date}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono font-semibold tabular-nums text-[#16261e]">
                      {financialValue(inv.outstanding)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        router.push(`/invoices/${encodeURIComponent(inv.invoice_number)}/payment`)
                      }
                      className="rounded-md border border-[#07865e]/30 bg-[#e9f6ef] px-2 py-1 text-[11px] font-semibold text-[#056b4b] transition hover:bg-[#07865e] hover:text-white"
                    >
                      Collect
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}

function ViewerWidgets({ accessToken, tenantId }: RoleDashboardWidgetsProps) {
  const from = monthStartISO();
  const to = todayISO();

  const pnlQ = useQuery({
    queryKey: ["workspace", "dashboard", "viewer-pnl", tenantId, from, to],
    queryFn: accessToken ? () => getProfitAndLossReport(accessToken, from, to) : skipToken,
    staleTime: 60_000,
  });
  const bsQ = useQuery({
    queryKey: ["workspace", "dashboard", "viewer-bs", tenantId, to],
    queryFn: accessToken ? () => getBalanceSheetReport(accessToken, to) : skipToken,
    staleTime: 60_000,
  });

  const reportCards = [
    { title: "Trial Balance", desc: "Verify Σ Dr = Σ Cr across all accounts", icon: Scale, href: "/reports" },
    { title: "Profit & Loss", desc: "Income, COGS, expenses & net profit", icon: TrendingUp, href: "/reports" },
    { title: "Balance Sheet", desc: "Assets, liabilities & equity position", icon: Building2, href: "/reports" },
    { title: "Cash Flow", desc: "Cash, petty cash & bank movements", icon: Wallet, href: "/reports" },
  ];

  return (
    <section className="mt-5 space-y-4" aria-label="Executive read-only snapshot">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
                THIS MONTH P&L
              </p>
              <h3 className="text-base font-semibold text-[#16261e]">Executive income snapshot</h3>
            </div>
            <FileBarChart className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="text-[#6b7d73]">Income</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#16261e]">
                {pnlQ.isPending ? "…" : financialValue(pnlQ.data?.total_income ?? "0.00")}
              </p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="text-[#6b7d73]">Expenses + COGS</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#16261e]">
                {pnlQ.isPending
                  ? "…"
                  : financialValue(
                      (
                        parseMoney(pnlQ.data?.total_expenses) + parseMoney(pnlQ.data?.total_cogs)
                      ).toFixed(2)
                    )}
              </p>
            </div>
            <div className="col-span-2 flex items-center justify-between rounded-xl border border-[#07865e]/25 bg-[#e9f6ef] px-3.5 py-2.5">
              <span className="font-semibold text-[#056b4b]">Net profit (MTD)</span>
              <span className="font-mono text-sm font-bold text-[#056b4b]">
                {pnlQ.isPending ? "…" : financialValue(pnlQ.data?.net_profit ?? "0.00")}
              </span>
            </div>
          </div>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
                BALANCE SHEET
              </p>
              <h3 className="text-base font-semibold text-[#16261e]">Financial position</h3>
            </div>
            <StatusBadge status={bsQ.data?.balanced === false ? "warning" : "active"} />
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="text-[#6b7d73]">Assets</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#16261e]">
                {bsQ.isPending ? "…" : financialValue(bsQ.data?.total_assets ?? "0.00")}
              </p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="text-[#6b7d73]">Liabilities</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#16261e]">
                {bsQ.isPending ? "…" : financialValue(bsQ.data?.total_liabilities ?? "0.00")}
              </p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="text-[#6b7d73]">Equity</p>
              <p className="mt-1 font-mono text-sm font-bold text-[#16261e]">
                {bsQ.isPending ? "…" : financialValue(bsQ.data?.total_equity ?? "0.00")}
              </p>
            </div>
          </div>
        </Card>
      </div>

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
              FINANCIAL REPORTS
            </p>
            <h3 className="text-base font-semibold text-[#16261e]">Quick report access & export</h3>
          </div>
          <Link
            href="/reports"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
          >
            Open report center <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {reportCards.map(({ title, desc, icon: Icon, href }) => (
            <Link
              key={title}
              href={href}
              className="group flex flex-col justify-between rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3.5 transition hover:border-[#07865e]/40 hover:bg-white"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#e9f6ef] text-[#07865e]">
                  <Icon className="h-4 w-4" />
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#86948c] transition group-hover:translate-x-0.5 group-hover:text-[#07865e]" />
              </div>
              <div className="mt-3">
                <p className="text-xs font-semibold text-[#16261e]">{title}</p>
                <p className="mt-0.5 text-[11px] text-[#6b7d73]">{desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </Card>
    </section>
  );
}
