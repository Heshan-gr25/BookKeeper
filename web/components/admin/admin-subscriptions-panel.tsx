"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CreditCard, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { adminListSubscriptions, listSubscriptionPlans } from "@/lib/api/admin";
import type {
  AdminSubscriptionSummary,
  AuthTenant,
  SubscriptionPlanItem,
} from "@/lib/api/types";
import { DataTable, type DataTableColumn } from "../ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "../ui/primitives";
import { formatDateShort, formatLKR, PLAN_CATALOG } from "./admin-types";
import { PlanCatalogModal } from "./plan-catalog-modal";
import { SubscriptionDetailDrawer } from "./subscription-detail-drawer";

interface AdminSubscriptionsPanelProps {
  accessToken: string;
  firms: AuthTenant[];
  onNotify: (msg: string, isError?: boolean) => void;
}

type StatusTab = "all" | "active" | "expiring" | "attention" | "pending";

function isExpiringSoon(periodEnd?: string | null): boolean {
  if (!periodEnd) return false;
  const end = new Date(periodEnd).getTime();
  const now = Date.now();
  const thirtyDays = 30 * 24 * 60 * 60 * 1000;
  return end > now && end - now <= thirtyDays;
}

export function AdminSubscriptionsPanel({
  accessToken,
  onNotify,
}: AdminSubscriptionsPanelProps) {
  const searchParams = useSearchParams();
  const initialTenant = searchParams.get("tenant");

  const [rows, setRows] = useState<AdminSubscriptionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>(
    PLAN_CATALOG.map((p) => ({
      id: p.id,
      label: p.label,
      price_lkr: p.priceLKR,
      summary: p.summary,
    }))
  );

  const [search, setSearch] = useState("");
  const [statusTab, setStatusTab] = useState<StatusTab>("all");
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(initialTenant);
  const [showPlanModal, setShowPlanModal] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [subRes, planRes] = await Promise.all([
        adminListSubscriptions(accessToken),
        listSubscriptionPlans(accessToken),
      ]);
      setRows(subRes.subscriptions ?? []);
      if (planRes.plans && planRes.plans.length > 0) {
        setPlans(planRes.plans);
      }
    } catch {
      onNotify("Could not load subscriptions.", true);
    } finally {
      setLoading(false);
    }
  }, [accessToken, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (initialTenant) {
      setSelectedTenantId(initialTenant);
    }
  }, [initialTenant]);

  const counts = useMemo(() => {
    let active = 0;
    let expiring = 0;
    let attention = 0;
    let pending = 0;
    for (const r of rows) {
      if (r.status === "active") active++;
      if (r.status === "active" && isExpiringSoon(r.current_period_end)) expiring++;
      if (
        r.status === "past_due" ||
        r.status === "expired" ||
        r.status === "suspended" ||
        r.status === "unassigned"
      ) {
        attention++;
      }
      if (r.pending_payments_count > 0) pending++;
    }
    return { all: rows.length, active, expiring, attention, pending };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (
        q &&
        !r.firm_name.toLowerCase().includes(q) &&
        !r.domain.toLowerCase().includes(q) &&
        !r.plan.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (statusTab === "active") return r.status === "active";
      if (statusTab === "expiring") return r.status === "active" && isExpiringSoon(r.current_period_end);
      if (statusTab === "attention") {
        return (
          r.status === "past_due" ||
          r.status === "expired" ||
          r.status === "suspended" ||
          r.status === "unassigned"
        );
      }
      if (statusTab === "pending") return r.pending_payments_count > 0;
      return true;
    });
  }, [rows, search, statusTab]);

  const selectedFirm = useMemo(
    () => rows.find((r) => r.tenant_id === selectedTenantId) ?? null,
    [rows, selectedTenantId]
  );

  const columns = useMemo<DataTableColumn<AdminSubscriptionSummary>[]>(
    () => [
      {
        accessorKey: "firm_name",
        header: "Firm",
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#16261e]">{row.original.firm_name}</div>
            <code className="text-[11.5px] text-[#6b7d73]">{row.original.domain}</code>
          </div>
        ),
      },
      {
        accessorKey: "plan",
        header: "Plan",
        cell: ({ row }) => (
          <span className="font-medium capitalize text-[#1b2b25]">
            {row.original.plan === "unassigned" ? "—" : row.original.plan}
          </span>
        ),
      },
      {
        accessorKey: "monthly_price_lkr",
        header: "Monthly Rate",
        cell: ({ row }) => (
          <span className="font-semibold text-[#16261e]">
            {Number(row.original.monthly_price_lkr) > 0
              ? formatLKR(row.original.monthly_price_lkr)
              : "—"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "current_period_end",
        header: "Valid Until",
        cell: ({ row }) => (
          <span className="text-xs text-[#5c6f64]">
            {row.original.current_period_end
              ? formatDateShort(row.original.current_period_end)
              : "—"}
          </span>
        ),
      },
      {
        accessorKey: "pending_payments_count",
        header: "Pending Receipts",
        cell: ({ row }) =>
          row.original.pending_payments_count > 0 ? (
            <span className="inline-flex items-center rounded-full border border-[#fde68a] bg-[#fffbeb] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#b45309]">
              {row.original.pending_payments_count} pending
            </span>
          ) : (
            <span className="text-xs text-[#829089]">None</span>
          ),
      },
      {
        id: "actions",
        header: "Action",
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setSelectedTenantId(row.original.tenant_id)}
          >
            <CreditCard className="h-3.5 w-3.5" />
            Manage
          </Button>
        ),
      },
    ],
    []
  );

  const tabs: Array<{ id: StatusTab; label: string; count: number }> = [
    { id: "all", label: "All", count: counts.all },
    { id: "active", label: "Active", count: counts.active },
    { id: "expiring", label: "Expiring soon", count: counts.expiring },
    { id: "attention", label: "Needs attention", count: counts.attention },
    { id: "pending", label: "Pending receipts", count: counts.pending },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Subscriptions & Billing"
        subtitle="Manage firm plans, LKR 3,000/branch billing, and manual bank transfer verification at scale."
        actions={
          <>
            <Button variant="secondary" onClick={() => void loadData()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <Button variant="primary" onClick={() => setShowPlanModal(true)}>
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Manage Plans
            </Button>
          </>
        }
      />

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Active Firms</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#16261e]">
            {counts.active}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Expiring (30d)</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#b45309]">
            {counts.expiring}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Needs Attention</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#b91c1c]">
            {counts.attention}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Pending Receipts</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#07865e]">
            {counts.pending}
          </div>
        </Card>
      </div>

      {/* Search + Filter Tabs + Paginated Table */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {tabs.map((tab) => {
              const active = statusTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] ${
                    active
                      ? "bg-[#eaf7f1] text-[#0b6e4f]"
                      : "bg-transparent text-[#5c6f64] hover:bg-[#f5f8f6] hover:text-[#16261e]"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10.5px] ${
                      active ? "bg-[#d5efe2] text-[#0b6e4f]" : "bg-[#eff4f1] text-[#6b7d73]"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[240px] flex-1 sm:max-w-[300px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search firm, domain, or plan..."
              className="pl-9"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredRows}
          loading={loading}
          pageSize={15}
          emptyTitle="No matching firm subscriptions"
          emptyDescription="Try clearing your search or switching status filters."
        />
      </Card>

      <SubscriptionDetailDrawer
        firm={selectedFirm}
        accessToken={accessToken}
        plans={plans}
        onClose={() => setSelectedTenantId(null)}
        onChanged={() => void loadData()}
        onNotify={onNotify}
      />

      <PlanCatalogModal
        open={showPlanModal}
        accessToken={accessToken}
        onClose={() => setShowPlanModal(false)}
        onSaved={() => void loadData()}
        onNotify={onNotify}
      />
    </div>
  );
}
