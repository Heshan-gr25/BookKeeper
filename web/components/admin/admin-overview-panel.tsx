"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  Lock,
  Plus,
  ScrollText,
  Search,
  ShieldCheck,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  useAdminAuditLogs,
  useAdminFirms,
  useAdminSubscriptions,
  useAdminUsers,
  useApiHealth,
} from "@/hooks/use-admin-queries";
import {
  Button,
  Card,
  Input,
  LoadError,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import { formatDateTime, formatLKR, getSubscriptionOverview } from "./admin-types";

function OverviewMetric({
  label,
  value,
  note,
  href,
  icon: Icon,
  iconClassName,
  unavailable,
  onRetry,
}: {
  label: string;
  value: string | number;
  note: string;
  href: string;
  icon: LucideIcon;
  iconClassName: string;
  unavailable: boolean;
  onRetry: () => void;
}) {
  return (
    <Card className="h-full">
      <div className="flex items-center justify-between text-xs font-semibold text-[#6b7d73]">
        <Link
          href={href}
          className="rounded-sm hover:text-[#07865e] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#07865e]"
        >
          {label}
        </Link>
        <Icon className={`h-4 w-4 ${iconClassName}`} />
      </div>
      <Link
        href={href}
        className="mt-2 inline-block rounded-sm text-2xl font-bold text-[#16261e] no-underline hover:text-[#056b4b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#07865e]"
      >
        {value}
      </Link>
      {unavailable ? (
        <div role="alert" className="mt-1 flex items-center justify-between gap-2 text-xs text-[#a32035]">
          <span>Could not load {label.toLowerCase()}.</span>
          <Button variant="ghost" size="sm" onClick={onRetry}>Retry</Button>
        </div>
      ) : (
        <p className="mt-1 text-xs text-[#6b7d73]">{note}</p>
      )}
    </Card>
  );
}

export function AdminOverviewPanel({ accessToken }: { accessToken: string }) {
  const [quickQuery, setQuickQuery] = useState("");
  const firmsQ = useAdminFirms(accessToken);
  const usersQ = useAdminUsers(accessToken);
  const auditQ = useAdminAuditLogs(accessToken, { limit: 6 });
  const subscriptionsQ = useAdminSubscriptions(accessToken);
  const healthQ = useApiHealth(true);

  const firms = firmsQ.data?.firms ?? [];
  const users = usersQ.data?.users ?? [];
  const auditLogs = auditQ.data?.audit_logs ?? [];
  const subscriptions = subscriptionsQ.data?.subscriptions ?? [];
  const { upcoming: renewals, needsAttentionCount } = getSubscriptionOverview(subscriptions);

  const activeFirms = firms.filter((firm) => firm.status === "active").length;
  const activeUsers = users.filter((user) => user.status === "active").length;
  const inactiveUsers = users.filter((user) => user.status !== "active").length;
  const now = Date.now();
  const lockedUsers = users.filter(
    (user) => user.locked_until && new Date(user.locked_until).getTime() > now
  ).length;
  const recentlyActiveUsers = users.filter(
    (user) => user.last_login_at && now - new Date(user.last_login_at).getTime() <= 7 * 86_400_000
  ).length;
  const activeMrrLkr = subscriptions
    .filter((sub) => sub.status === "active")
    .reduce((sum, sub) => sum + (Number(sub.monthly_price_lkr) || 0), 0);

  const normalizedQuery = quickQuery.trim().toLowerCase();
  const matchedFirms = normalizedQuery
    ? firms
        .filter((f) =>
          [f.name, f.domain ?? ""].join(" ").toLowerCase().includes(normalizedQuery)
        )
        .slice(0, 4)
    : [];
  const matchedUsers = normalizedQuery
    ? users
        .filter((u) =>
          [u.email, u.role, u.tenant_name ?? ""].join(" ").toLowerCase().includes(normalizedQuery)
        )
        .slice(0, 4)
    : [];

  const firmsUnavailable = firmsQ.isError && !firmsQ.data;
  const usersUnavailable = usersQ.isError && !usersQ.data;
  const subscriptionsUnavailable = subscriptionsQ.isError && !subscriptionsQ.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform overview"
        subtitle="Monitor registered firms, platform users, subscription health, and live security events."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/firms/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#07865e] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#056b4b]"
            >
              <Plus className="h-3.5 w-3.5" /> Create firm
            </Link>
            <Link
              href="/admin/subscriptions"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce6e0] bg-white px-3 py-2 text-xs font-semibold text-[#16261e] transition hover:border-[#07865e]/40"
            >
              <CreditCard className="h-3.5 w-3.5 text-[#07865e]" /> Subscriptions
            </Link>
            <Link
              href="/admin/security"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce6e0] bg-white px-3 py-2 text-xs font-semibold text-[#16261e] transition hover:border-[#07865e]/40"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#07865e]" /> Security center
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-6">
        <OverviewMetric
          label="Registered firms"
          value={firmsQ.isPending ? "…" : firmsUnavailable ? "—" : firms.length}
          note={firmsQ.isPending ? "Loading firms…" : `${activeFirms} active tenants`}
          href="/admin/firms"
          icon={Building2}
          iconClassName="text-[#07865e]"
          unavailable={firmsUnavailable}
          onRetry={() => void firmsQ.refetch()}
        />
        <OverviewMetric
          label="Platform users"
          value={usersQ.isPending ? "…" : usersUnavailable ? "—" : users.length}
          note={usersQ.isPending ? "Loading users…" : `${activeUsers} active accounts`}
          href="/admin/users"
          icon={Users}
          iconClassName="text-[#07865e]"
          unavailable={usersUnavailable}
          onRetry={() => void usersQ.refetch()}
        />
        <OverviewMetric
          label="Active MRR"
          value={subscriptionsQ.isPending ? "…" : subscriptionsUnavailable ? "—" : formatLKR(activeMrrLkr.toFixed(2))}
          note="Active monthly billing plans"
          href="/admin/subscriptions"
          icon={TrendingUp}
          iconClassName="text-[#07865e]"
          unavailable={subscriptionsUnavailable}
          onRetry={() => void subscriptionsQ.refetch()}
        />
        <OverviewMetric
          label="Renewals (30d)"
          value={subscriptionsQ.isPending ? "…" : subscriptionsUnavailable ? "—" : renewals.length}
          note="Active subscriptions ending within 30 days"
          href="/admin/subscriptions"
          icon={CreditCard}
          iconClassName="text-[#b45309]"
          unavailable={subscriptionsUnavailable}
          onRetry={() => void subscriptionsQ.refetch()}
        />
        <OverviewMetric
          label="Needs attention"
          value={subscriptionsQ.isPending ? "…" : subscriptionsUnavailable ? "—" : needsAttentionCount}
          note="Past due, expired, suspended, or unassigned"
          href="/admin/subscriptions"
          icon={AlertTriangle}
          iconClassName="text-[#b91c1c]"
          unavailable={subscriptionsUnavailable}
          onRetry={() => void subscriptionsQ.refetch()}
        />
        <Card className="h-full">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6b7d73]">
            <span>API health</span>
            <Activity className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <StatusBadge status={healthQ.data?.status ?? (healthQ.isLoading ? "pending" : "offline")} />
            <span className="text-xs text-[#6b7d73]">{healthQ.data?.env ?? "—"}</span>
          </div>
          <p className="mt-1.5 text-xs text-[#6b7d73]">{healthQ.data?.service ?? "bookkeeper-api"}</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#07865e]" />
              <h2 className="text-sm font-semibold text-[#16261e]">User status breakdown</h2>
            </div>
            <Link href="/admin/users" className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline">
              Directory <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="text-[11px] text-[#6b7d73]">Active</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#07865e]">{activeUsers}</p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="text-[11px] text-[#6b7d73]">Active (7d)</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#16261e]">{recentlyActiveUsers}</p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="flex items-center gap-1 text-[11px] text-[#6b7d73]">
                <Lock className="h-3 w-3" /> Locked
              </p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#b91c1c]">{lockedUsers}</p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
              <p className="text-[11px] text-[#6b7d73]">Inactive</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#6b7d73]">{inactiveUsers}</p>
            </div>
          </div>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-[#07865e]" />
            <h2 className="text-sm font-semibold text-[#16261e]">Quick tenant & user lookup</h2>
          </div>
          <Input
            type="search"
            aria-label="Search firms and users"
            placeholder="Search firms, domains, or user emails…"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
          />
          {normalizedQuery ? (
            matchedFirms.length === 0 && matchedUsers.length === 0 ? (
              <p className="text-xs text-[#6b7d73]">No firms or users match “{quickQuery}”.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {matchedFirms.map((firm) => (
                  <Link
                    key={firm.id}
                    href={`/admin/firms/inspect?tenant=${encodeURIComponent(firm.id)}`}
                    className="flex items-center justify-between rounded-lg border border-[#eef3f0] px-2.5 py-1.5 transition hover:border-[#07865e]/40"
                  >
                    <span className="truncate font-medium text-[#16261e]">
                      {firm.name} {firm.domain ? `· ${firm.domain}` : ""}
                    </span>
                    <StatusBadge status={firm.status} />
                  </Link>
                ))}
                {matchedUsers.map((u) => (
                  <Link
                    key={u.id}
                    href={`/admin/users/manage?user=${encodeURIComponent(u.id)}`}
                    className="flex items-center justify-between rounded-lg border border-[#eef3f0] px-2.5 py-1.5 transition hover:border-[#07865e]/40"
                  >
                    <span className="truncate font-medium text-[#16261e]">
                      {u.email} · {u.role}
                    </span>
                    <StatusBadge status={u.status} />
                  </Link>
                ))}
              </div>
            )
          ) : (
            <p className="text-xs text-[#6b7d73]">
              Type a firm name, domain, or user email to jump straight to inspection or management.
            </p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-[#07865e]" />
              <h2 className="text-sm font-semibold text-[#16261e]">Recent security & audit events</h2>
            </div>
            <Link href="/admin/audit" className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline">
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {auditQ.isError && !auditQ.data ? (
            <LoadError resource="audit events" retry={() => void auditQ.refetch()} />
          ) : auditQ.isPending ? (
            <p className="text-xs text-[#6b7d73]">Loading audit events…</p>
          ) : auditLogs.length === 0 ? (
            <p className="text-xs text-[#6b7d73]">No audit events recorded yet.</p>
          ) : (
            <ul className="divide-y divide-[#eff4f1]">
              {auditLogs.map((log) => (
                <li key={log.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#16261e]">
                      {log.action} · {log.resource_type}
                    </p>
                    <p className="truncate text-[#6b7d73]">
                      {log.actor_email || "system"} · {formatDateTime(log.created_at)}
                    </p>
                  </div>
                  <StatusBadge status={log.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#07865e]" />
              <h2 className="text-sm font-semibold text-[#16261e]">Upcoming subscription renewals</h2>
            </div>
            <Link href="/admin/subscriptions" className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline">
              Manage <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {subscriptionsUnavailable ? (
            <LoadError resource="subscriptions" retry={() => void subscriptionsQ.refetch()} />
          ) : subscriptionsQ.isPending ? (
            <p className="text-xs text-[#6b7d73]">Loading upcoming renewals…</p>
          ) : renewals.length === 0 ? (
            <p className="text-xs text-[#6b7d73]">No active subscriptions expire within 30 days.</p>
          ) : (
            <ul className="divide-y divide-[#eff4f1]">
              {renewals.slice(0, 6).map((subscription) => {
                const manageHref = `/admin/subscriptions/manage?tenant=${encodeURIComponent(subscription.tenant_id)}`;
                return (
                  <li key={subscription.tenant_id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <Link href={manageHref} className="truncate font-semibold text-[#16261e] hover:text-[#07865e] hover:underline">
                        {subscription.firm_name || subscription.domain || "Unnamed firm"}
                      </Link>
                      <p className="truncate text-[#6b7d73]">
                        {subscription.domain} · {subscription.plan} · {formatLKR(subscription.monthly_price_lkr)}
                      </p>
                      <p className="truncate text-[#6b7d73]">
                        Ends {formatDateTime(subscription.current_period_end ?? undefined)}
                      </p>
                    </div>
                    <Link href={manageHref} className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#07865e] hover:underline">
                      Manage <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
