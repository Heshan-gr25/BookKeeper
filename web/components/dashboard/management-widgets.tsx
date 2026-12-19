"use client";

import Link from "next/link";
import {
  ArrowRight,
  Building2,
  GitBranch,
  Lock,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { useWorkspaceApprovals } from "@/hooks/use-workspace-queries";
import { Card, StatusBadge } from "@/components/ui/primitives";
import { financialValue } from "@/features/workspace/branch-books";
import type { AuthTenant, AuthUser } from "@/lib/api/types";
import type { UserRole } from "@/features/workspace/dashboard-config";

export function ManagementInsightsWidgets({
  role,
  accessToken,
  canApprove,
  tenants,
  users,
}: {
  role: UserRole;
  accessToken: string | null;
  canApprove: boolean;
  tenants: AuthTenant[];
  users: AuthUser[];
}) {
  const approvalsQ = useWorkspaceApprovals(canApprove ? accessToken : null, canApprove);
  const pendingApprovals = (approvalsQ.data?.approvals ?? []).filter(
    (item) => item.state === "pending_approval"
  );

  const businesses = tenants.filter((t) => t.type === "business");
  const branches = tenants.filter((t) => t.type === "branch");
  const unassignedBranches = branches.filter(
    (b) => !businesses.some((biz) => biz.id === b.parent_id)
  );

  const now = Date.now();
  const activeUsers = users.filter((u) => u.status === "active").length;
  const inactiveUsers = users.filter((u) => u.status !== "active").length;
  const lockedUsers = users.filter(
    (u) => u.locked_until && new Date(u.locked_until).getTime() > now
  ).length;
  const pendingInviteUsers = users.filter(
    (u) => u.must_change_password || u.invitation_state === "valid"
  ).length;

  return (
    <section className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2" aria-label="Organization overview">
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
              TENANT HIERARCHY
            </p>
            <h3 className="text-base font-semibold text-[#16261e]">
              {role === "Business Owner" ? "Branches under your business" : "Businesses & branches"}
            </h3>
          </div>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
          >
            Manage <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {businesses.length === 0 && branches.length === 0 ? (
          <p className="text-xs text-[#6b7d73]">
            No child businesses or branches have been created yet.
          </p>
        ) : (
          <div className="space-y-3">
            {businesses.map((biz) => {
              const childBranches = branches.filter((b) => b.parent_id === biz.id);
              return (
                <div
                  key={biz.id}
                  className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Building2 className="h-4 w-4 shrink-0 text-[#07865e]" />
                      <span className="truncate text-xs font-semibold text-[#16261e]">
                        {biz.name}
                      </span>
                    </div>
                    <StatusBadge status={biz.status} />
                  </div>
                  {childBranches.length > 0 ? (
                    <ul className="mt-2 space-y-1.5 border-l-2 border-[#d5e6dc] pl-3">
                      {childBranches.map((br) => (
                        <li
                          key={br.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="flex min-w-0 items-center gap-1.5 text-[#34443a]">
                            <GitBranch className="h-3 w-3 shrink-0 text-[#6b7d73]" />
                            <span className="truncate">{br.name}</span>
                          </span>
                          <StatusBadge status={br.status} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1.5 pl-6 text-[11px] text-[#6b7d73]">No branches yet</p>
                  )}
                </div>
              );
            })}

            {unassignedBranches.length > 0 && (
              <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-3">
                <p className="mb-2 text-[11px] font-semibold text-[#6b7d73]">Branches</p>
                <ul className="space-y-1.5">
                  {unassignedBranches.map((br) => (
                    <li
                      key={br.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#16261e]">
                        <Store className="h-3.5 w-3.5 shrink-0 text-[#07865e]" />
                        <span className="truncate">{br.name}</span>
                      </span>
                      <StatusBadge status={br.status} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="space-y-4">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86948c]">
                TEAM HEALTH
              </p>
              <h3 className="text-base font-semibold text-[#16261e]">User access summary</h3>
            </div>
            <Users className="h-4 w-4 text-[#07865e]" />
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-2.5">
              <p className="text-[11px] text-[#6b7d73]">Active</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#07865e]">{activeUsers}</p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-2.5">
              <p className="text-[11px] text-[#6b7d73]">Inactive</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#6b7d73]">
                {inactiveUsers}
              </p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-2.5">
              <p className="flex items-center gap-1 text-[11px] text-[#6b7d73]">
                <Lock className="h-3 w-3" /> Locked
              </p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#b91c1c]">{lockedUsers}</p>
            </div>
            <div className="rounded-xl border border-[#e8eeea] bg-[#fafcfb] p-2.5">
              <p className="text-[11px] text-[#6b7d73]">Temp pwd</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#b45309]">
                {pendingInviteUsers}
              </p>
            </div>
          </div>
        </Card>

        {canApprove && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#07865e]" />
                <h3 className="text-sm font-semibold text-[#16261e]">
                  Pending approvals ({approvalsQ.isPending ? "…" : pendingApprovals.length})
                </h3>
              </div>
              <Link
                href="/approvals"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
              >
                Open queue <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {approvalsQ.isPending ? (
              <p className="text-xs text-[#6b7d73]">Loading approval queue…</p>
            ) : pendingApprovals.length === 0 ? (
              <p className="text-xs text-[#6b7d73]">No entries awaiting your approval.</p>
            ) : (
              <ul className="divide-y divide-[#eff4f1]">
                {pendingApprovals.slice(0, 4).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#16261e]">
                        {item.summary || item.entity_type}
                      </p>
                      <p className="text-[11px] text-[#6b7d73]">
                        {item.submitted_at ? item.submitted_at.slice(0, 10) : "Pending"} · {financialValue(item.amount_lkr)}
                      </p>
                    </div>
                    <StatusBadge status={item.state} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </section>
  );
}
