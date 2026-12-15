"use client";

import Link from "next/link";
import { Activity, ArrowRight, Building2, CreditCard, ScrollText, Users } from "lucide-react";
import {
  useAdminAuditLogs,
  useAdminExpiringSubscriptions,
  useAdminFirms,
  useAdminUsers,
  useApiHealth,
} from "@/hooks/use-admin-queries";
import { Card, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { formatDateTime, formatLKR } from "./admin-types";

export function AdminOverviewPanel({ accessToken }: { accessToken: string }) {
  const firmsQ = useAdminFirms(accessToken);
  const usersQ = useAdminUsers(accessToken);
  const auditQ = useAdminAuditLogs(accessToken, { limit: 6 });
  const expiringQ = useAdminExpiringSubscriptions(accessToken, 30);
  const healthQ = useApiHealth(true);

  const firms = firmsQ.data?.firms ?? [];
  const users = usersQ.data?.users ?? [];
  const auditLogs = auditQ.data?.audit_logs ?? [];
  const expiring = expiringQ.data?.subscriptions ?? [];

  const activeFirms = firms.filter((f) => f.status === "active").length;
  const activeUsers = users.filter((u) => u.status === "active").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform overview"
        subtitle="Monitor registered firms, platform users, subscription health, and live security events."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between text-xs font-semibold text-[#6b7d73]">
            <span>Registered firms</span>
            <Building2 className="h-4 w-4 text-[#07865e]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#16261e]">{firms.length}</p>
          <p className="mt-1 text-xs text-[#6b7d73]">{activeFirms} active tenants</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between text-xs font-semibold text-[#6b7d73]">
            <span>Platform users</span>
            <Users className="h-4 w-4 text-[#07865e]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#16261e]">{users.length}</p>
          <p className="mt-1 text-xs text-[#6b7d73]">{activeUsers} active accounts</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between text-xs font-semibold text-[#6b7d73]">
            <span>Renewals (30d)</span>
            <CreditCard className="h-4 w-4 text-[#b45309]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#16261e]">{expiring.length}</p>
          <p className="mt-1 text-xs text-[#6b7d73]">Subscriptions expiring soon</p>
        </Card>

        <Card>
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
          {auditLogs.length === 0 ? (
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
          {expiring.length === 0 ? (
            <p className="text-xs text-[#6b7d73]">No subscriptions expiring within 30 days.</p>
          ) : (
            <ul className="divide-y divide-[#eff4f1]">
              {expiring.slice(0, 6).map((sub) => (
                <li key={sub.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold capitalize text-[#16261e]">
                      {sub.plan} · {formatLKR(sub.monthly_price_lkr)}
                    </p>
                    <p className="truncate text-[#6b7d73]">
                      Ends {formatDateTime(sub.current_period_end)}
                    </p>
                  </div>
                  <StatusBadge status={sub.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
