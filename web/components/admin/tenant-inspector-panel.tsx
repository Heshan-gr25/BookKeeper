"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  ChevronRight,
  CreditCard,
  Eye,
  FileText,
  Landmark,
  ScrollText,
  Users,
} from "lucide-react";
import {
  adminInspectTenant,
  adminSaveTenant,
  adminUpdateTenantNodeStatus,
  type TenantInspectResponse,
} from "@/lib/api/client";
import { DataTable } from "../ui/data-table";
import { Drawer } from "../ui/drawer";
import { Button, Card, StatusBadge } from "../ui/primitives";
import { formatDateShort, formatDateTime, formatLKR, formatRoleLabel } from "./admin-types";

type InspectTab = "children" | "users" | "accounting" | "audit" | "billing";

interface TenantInspectorPanelProps {
  tenantId: string;
  accessToken: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function TenantInspectorPanel(props: TenantInspectorPanelProps) {
  return <TenantInspector key={props.tenantId} {...props} />;
}

function TenantInspector({
  tenantId,
  accessToken,
  onNotify,
}: TenantInspectorPanelProps) {
  const [data, setData] = useState<TenantInspectResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectTab>("children");
  const [toggling, setToggling] = useState(false);
  const [editor, setEditor] = useState<"business" | "branch" | "rename" | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedAudit, setSelectedAudit] = useState<
    TenantInspectResponse["audit_logs"][number] | null
  >(null);

  const loadInspector = useCallback(async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const res = await adminInspectTenant(accessToken, tenantId);
      setData(res);
      if (res.node.type === "branch") {
        setActiveTab("accounting");
      } else {
        setActiveTab("children");
      }
    } catch {
      setNotFound(true);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [accessToken, tenantId]);

  useEffect(() => {
    void loadInspector();
  }, [loadInspector]);

  async function handleToggleNodeStatus(targetId: string, currentStatus: string, label: string) {
    const next = currentStatus === "active" ? "suspended" : "active";
    setToggling(true);
    try {
      await adminUpdateTenantNodeStatus(accessToken, targetId, next);
      onNotify(`${label} marked ${next}.`);
      await loadInspector();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update status.", true);
    } finally {
      setToggling(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 animate-pulse rounded-xl bg-[#eff4f1]" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-[#eff4f1]" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-[#eff4f1]" />
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <Card className="py-12 text-center">
        <h2 className="text-base font-bold text-[#16261e]">Entity not found</h2>
        <p className="mt-1 text-xs text-[#6b7d73]">
          This firm, business, or branch could not be located.
        </p>
        <div className="mt-4">
          <Link
            href="/admin/firms"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[#07865e] px-4 text-xs font-semibold text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Firms
          </Link>
        </div>
      </Card>
    );
  }

  const { node, breadcrumbs, children, kpis, users, accounts, invoices, journals, audit_logs, subscription } = data;
  const childLabel = node.type === "firm" ? "Businesses" : "Branches";

  const tabs: Array<{ id: InspectTab; label: string; count?: number }> = [
    ...(node.type !== "branch"
      ? [{ id: "children" as const, label: childLabel, count: children.length }]
      : []),
    { id: "users", label: "Users & Logins", count: kpis.total_users },
    { id: "accounting", label: "Accounts & Sales", count: kpis.invoices_count },
    { id: "audit", label: "Audit Trail", count: audit_logs.length },
    { id: "billing", label: "Billing" },
  ];

  return (
    <div className="space-y-5">
      {/* Interactive Breadcrumbs: Firms / Firm / Business / Branch */}
      <nav aria-label="Hierarchy breadcrumbs" className="flex flex-wrap items-center gap-1.5 text-xs">
        <Link
          href="/admin/firms"
          className="font-semibold text-[#5c6f64] transition-colors hover:text-[#07865e]"
        >
          Firms
        </Link>
        {breadcrumbs.map((crumb, idx) => {
          const isLast = idx === breadcrumbs.length - 1;
          return (
            <span key={crumb.id} className="inline-flex items-center gap-1.5">
              <ChevronRight className="h-3.5 w-3.5 text-[#9aa8a0]" />
              {isLast ? (
                <span className="font-bold text-[#16261e]">{crumb.name}</span>
              ) : (
                <Link
                  href={`/admin/firms/inspect?id=${crumb.id}`}
                  className="font-semibold text-[#5c6f64] transition-colors hover:text-[#07865e]"
                >
                  {crumb.name}
                </Link>
              )}
            </span>
          );
        })}
      </nav>

      {/* Node Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#16261e]">{node.name}</h1>
            <span className="rounded-full border border-[#dce5e0] bg-[#f5f8f6] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#4a5c53]">
              {node.type}
            </span>
            <StatusBadge status={node.status} />
          </div>
          <p className="mt-1 text-xs text-[#6b7d73]">
            {node.domain ? `${node.domain} · ` : ""}Created {formatDateShort(node.created_at)} ·
            Read-only ledger inspection
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/admin/users?tenant=${node.id}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#dce5e0] bg-white px-3 text-xs font-medium text-[#1b2b25] hover:bg-[#f5f8f6]"
          >
            <Users className="h-3.5 w-3.5 text-[#07865e]" />
            Manage Users
          </Link>
          <Button disabled={saving} onClick={() => {
            setEditor("rename");
            setName(node.name);
          }}>Rename</Button>
          {(node.type === "firm" || node.type === "business") && (
            <Button disabled={saving || node.status !== "active"} onClick={() => {
              setEditor(node.type === "firm" ? "business" : "branch");
              setName("");
            }}>Add {node.type === "firm" ? "business" : "branch"}</Button>
          )}
          {editor && (
            <form className="flex w-full flex-wrap items-end gap-2" onSubmit={async (event) => {
              event.preventDefault();
              if (saving || !name.trim()) return;
              setSaving(true);
              try {
                await adminSaveTenant(accessToken, node.id, name.trim(), editor === "rename" ? undefined : editor);
                setEditor(null);
                onNotify(editor === "rename" ? "Name updated." : "Created successfully.");
                await loadInspector();
              } catch (error) {
                onNotify(error instanceof Error ? error.message : "Could not save changes.", true);
              } finally {
                setSaving(false);
              }
            }}>
              <label className="grid gap-1 text-sm">
                {editor === "rename" ? "New name" : `New ${editor} name`}
                <input className="rounded-lg border bg-white p-2" required maxLength={150}
                  disabled={saving} value={name} onChange={(event) => setName(event.target.value)} />
              </label>
              <Button type="submit" disabled={saving || !name.trim()}>{saving ? "Saving…" : "Save"}</Button>
              <Button type="button" disabled={saving} onClick={() => setEditor(null)}>Cancel</Button>
            </form>
          )}
          <Link
            href={`/admin/subscriptions/manage?tenant=${node.id}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#dce5e0] bg-white px-3 text-xs font-medium text-[#1b2b25] hover:bg-[#f5f8f6]"
          >
            <CreditCard className="h-3.5 w-3.5 text-[#07865e]" />
            Manage Billing
          </Link>
          <Button
            size="sm"
            variant={node.status === "active" ? "danger" : "primary"}
            disabled={toggling}
            onClick={() => void handleToggleNodeStatus(node.id, node.status, node.name)}
          >
            {node.status === "active" ? "Suspend" : "Reactivate"}
          </Button>
        </div>
      </div>

      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">
            {node.type === "branch" ? "Accounts" : childLabel}
          </div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#16261e]">
            {node.type === "branch" ? kpis.accounts_count : kpis.children_count}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Users (Active / Total)</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#16261e]">
            {kpis.active_users} <span className="text-sm font-medium text-[#6b7d73]">/ {kpis.total_users}</span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Sales Volume (LKR)</div>
          <div className="mt-1 text-xl font-bold tracking-[-0.03em] text-[#07865e]">
            {formatLKR(kpis.sales_total_lkr)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#6b7d73]">
            Collected: {formatLKR(kpis.collected_lkr)} · {kpis.invoices_count} invoices
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Audit Events (30d)</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#16261e]">
            {kpis.audit_events_30d}
          </div>
          <div className="mt-0.5 text-[11px] text-[#6b7d73]">
            {kpis.journal_entries_count} journal entries
          </div>
        </Card>
      </div>

      {/* Tabs */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-1.5 border-b border-[#e8efeb] pb-3">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] ${
                  active
                    ? "bg-[#eaf7f1] text-[#0b6e4f]"
                    : "text-[#5c6f64] hover:bg-[#f5f8f6] hover:text-[#16261e]"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10.5px] ${
                      active ? "bg-[#d5efe2] text-[#0b6e4f]" : "bg-[#eff4f1] text-[#6b7d73]"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Sub-units (Businesses or Branches) */}
        {activeTab === "children" && (
          <DataTable
            columns={[
              {
                accessorKey: "name",
                header: node.type === "firm" ? "Business" : "Branch",
                cell: ({ row }) => (
                  <Link
                    href={`/admin/firms/inspect?id=${row.original.id}`}
                    className="group inline-flex items-center gap-2 font-semibold text-[#16261e] hover:text-[#07865e]"
                  >
                    <Building2 className="h-4 w-4 text-[#07865e]" />
                    <span>{row.original.name}</span>
                    <ChevronRight className="h-3.5 w-3.5 text-[#829089] transition-transform group-hover:translate-x-0.5" />
                  </Link>
                ),
              },
              {
                accessorKey: "type",
                header: "Type",
                cell: ({ row }) => (
                  <span className="capitalize text-[#5c6f64]">{row.original.type}</span>
                ),
              },
              {
                accessorKey: "child_count",
                header: "Sub-units",
              },
              {
                accessorKey: "user_count",
                header: "Users",
              },
              {
                accessorKey: "status",
                header: "Status",
                cell: ({ row }) => <StatusBadge status={row.original.status} />,
              },
              {
                id: "actions",
                header: "Action",
                enableSorting: false,
                cell: ({ row }) => (
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/admin/firms/inspect?id=${row.original.id}`}
                      className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-[#dce5e0] bg-white px-3 text-xs font-medium text-[#1b2b25] hover:bg-[#f5f8f6]"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#07865e]" />
                      Open
                    </Link>
                    <Button
                      size="sm"
                      variant={row.original.status === "active" ? "danger" : "secondary"}
                      disabled={toggling}
                      onClick={() =>
                        void handleToggleNodeStatus(
                          row.original.id,
                          row.original.status,
                          row.original.name
                        )
                      }
                    >
                      {row.original.status === "active" ? "Suspend" : "Activate"}
                    </Button>
                  </div>
                ),
              },
            ]}
            data={children}
            emptyTitle={`No ${childLabel.toLowerCase()} yet`}
            emptyDescription={`This ${node.type} does not have any child ${childLabel.toLowerCase()} registered yet.`}
          />
        )}

        {/* Users & Logins */}
        {activeTab === "users" && (
          <DataTable
            columns={[
              {
                accessorKey: "email",
                header: "User",
                cell: ({ row }) => (
                  <span className="font-semibold text-[#16261e]">{row.original.email}</span>
                ),
              },
              {
                accessorKey: "tenant_name",
                header: "Location",
              },
              {
                accessorKey: "role",
                header: "Role",
                cell: ({ row }) => formatRoleLabel(row.original.role),
              },
              {
                accessorKey: "status",
                header: "Status",
                cell: ({ row }) => <StatusBadge status={row.original.status} />,
              },
              {
                accessorKey: "last_login_at",
                header: "Last Login",
                cell: ({ row }) => (
                  <span className="text-xs text-[#5c6f64]">
                    {row.original.last_login_at ? formatDateTime(row.original.last_login_at) : "Never"}
                  </span>
                ),
              },
            ]}
            data={users}
            emptyTitle="No users in this scope"
            emptyDescription="Users created under this firm, business, or branch will appear here."
          />
        )}

        {/* Read-Only Accounts, Sales & Transactions */}
        {activeTab === "accounting" && (
          <div className="space-y-6">
            <div>
              <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.04em] text-[#5c6f64]">
                <Landmark className="h-4 w-4 text-[#07865e]" />
                Accounts ({accounts.length}) · Read-Only
              </div>
              <DataTable
                columns={[
                  { accessorKey: "account_code", header: "Code" },
                  { accessorKey: "name", header: "Account" },
                  {
                    accessorKey: "account_type",
                    header: "Type",
                    cell: ({ row }) => <span className="capitalize">{row.original.account_type || "—"}</span>,
                  },
                  { accessorKey: "tenant_name", header: "Branch" },
                  {
                    accessorKey: "opening_balance",
                    header: "Opening Balance",
                    cell: ({ row }) => formatLKR(row.original.opening_balance),
                  },
                ]}
                data={accounts}
                pageSize={10}
                emptyTitle="No accounts yet"
                emptyDescription="Accounts configured for this branch will appear here."
              />
            </div>

            <div>
              <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.04em] text-[#5c6f64]">
                <FileText className="h-4 w-4 text-[#07865e]" />
                Recent Invoices &amp; Sales ({invoices.length}) · Read-Only
              </div>
              <DataTable
                columns={[
                  { accessorKey: "invoice_number", header: "Invoice #" },
                  { accessorKey: "tenant_name", header: "Branch" },
                  {
                    accessorKey: "invoice_date",
                    header: "Date",
                    cell: ({ row }) => formatDateShort(row.original.invoice_date),
                  },
                  {
                    accessorKey: "total_amount",
                    header: "Total",
                    cell: ({ row }) => formatLKR(row.original.total_amount),
                  },
                  {
                    accessorKey: "paid_amount",
                    header: "Paid",
                    cell: ({ row }) => formatLKR(row.original.paid_amount),
                  },
                  {
                    accessorKey: "status",
                    header: "Status",
                    cell: ({ row }) => <StatusBadge status={row.original.status} />,
                  },
                ]}
                data={invoices}
                pageSize={10}
                emptyTitle="No invoices recorded"
                emptyDescription="Sales invoices issued under this scope will appear here."
              />
            </div>

            <div>
              <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.04em] text-[#5c6f64]">
                <ScrollText className="h-4 w-4 text-[#07865e]" />
                Recent Journal Entries ({journals.length}) · Read-Only
              </div>
              <DataTable
                columns={[
                  {
                    accessorKey: "entry_date",
                    header: "Date",
                    cell: ({ row }) => formatDateShort(row.original.entry_date),
                  },
                  { accessorKey: "tenant_name", header: "Branch" },
                  { accessorKey: "book_name", header: "Book" },
                  { accessorKey: "description", header: "Description" },
                  {
                    accessorKey: "state",
                    header: "State",
                    cell: ({ row }) => <StatusBadge status={row.original.state} />,
                  },
                ]}
                data={journals}
                pageSize={10}
                emptyTitle="No journal entries yet"
                emptyDescription="Accounting journal entries posted in this scope will appear here."
              />
            </div>
          </div>
        )}

        {/* Audit Trail ("Who changed what") */}
        {activeTab === "audit" && (
          <DataTable
            columns={[
              {
                accessorKey: "created_at",
                header: "Time",
                cell: ({ row }) => (
                  <span className="text-xs text-[#5c6f64]">
                    {formatDateTime(row.original.created_at)}
                  </span>
                ),
              },
              {
                accessorKey: "actor_email",
                header: "Changed By",
                cell: ({ row }) => (
                  <div>
                    <div className="font-medium text-[#16261e]">
                      {row.original.actor_email || "System"}
                    </div>
                    <div className="text-[11px] text-[#6b7d73]">
                      {formatRoleLabel(row.original.actor_role)}
                    </div>
                  </div>
                ),
              },
              { accessorKey: "event_type", header: "Event" },
              { accessorKey: "action", header: "Action" },
              { accessorKey: "tenant_name", header: "Scope" },
              {
                id: "diff",
                header: "Details",
                enableSorting: false,
                cell: ({ row }) => (
                  <Button size="sm" variant="secondary" onClick={() => setSelectedAudit(row.original)}>
                    Inspect
                  </Button>
                ),
              },
            ]}
            data={audit_logs}
            pageSize={15}
            emptyTitle="No audit activity"
            emptyDescription="Changes made by users in this scope will appear here."
          />
        )}

        {/* Billing */}
        {activeTab === "billing" && (
          <div className="space-y-4">
            {subscription ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4">
                  <div className="text-xs text-[#6b7d73]">Plan</div>
                  <div className="mt-1 text-base font-bold capitalize text-[#16261e]">
                    {subscription.plan}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4">
                  <div className="text-xs text-[#6b7d73]">Monthly Rate</div>
                  <div className="mt-1 text-base font-bold text-[#16261e]">
                    {formatLKR(subscription.monthly_price_lkr)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4">
                  <div className="text-xs text-[#6b7d73]">Status</div>
                  <div className="mt-1.5">
                    <StatusBadge status={subscription.status} />
                  </div>
                </div>
                <div className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4">
                  <div className="text-xs text-[#6b7d73]">Valid Until</div>
                  <div className="mt-1 text-base font-bold text-[#16261e]">
                    {formatDateShort(subscription.current_period_end)}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#6b7d73]">
                No direct subscription assigned to this node.
              </p>
            )}
            {node.type === "firm" && (() => {
              const usedBiz = children.length;
              const usedBr = children.reduce((sum, c) => sum + (c.child_count || 0), 0);
              const usedUsr = kpis.total_users;
              const quotas = [
                { label: "Businesses", used: usedBiz, max: node.max_businesses ?? null },
                { label: "Branches", used: usedBr, max: node.max_branches ?? null },
                { label: "Users", used: usedUsr, max: node.max_users ?? null },
              ];
              return (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#53645b]">Plan Quota Usage</div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {quotas.map((q) => {
                      const pct = q.max ? Math.min(100, Math.round((q.used / q.max) * 100)) : 0;
                      const over = q.max != null && q.used >= q.max;
                      return (
                        <div
                          key={q.label}
                          className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] px-4 py-3"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[#6b7d73]">{q.label}</span>
                            <span className={`font-bold tabular-nums ${over ? "text-[#b45309]" : "text-[#16261e]"}`}>
                              {q.used} / {q.max != null ? q.max : "Unlimited"}
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e4ece7]">
                            <div
                              className={`h-full rounded-full ${over ? "bg-[#d97706]" : "bg-[#07865e]"}`}
                              style={{ width: q.max ? `${pct}%` : "0%" }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
            <Link
              href={`/admin/subscriptions/manage?tenant=${node.id}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[#07865e] px-4 text-xs font-semibold text-white hover:bg-[#056b4b]"
            >
              <CreditCard className="h-3.5 w-3.5" />
              Manage Plan &amp; Quotas
            </Link>
          </div>
        )}
      </Card>

      {/* Audit Before/After Diff Drawer */}
      <Drawer
        open={Boolean(selectedAudit)}
        onClose={() => setSelectedAudit(null)}
        title={selectedAudit?.event_type ?? "Audit Event"}
        subtitle={
          selectedAudit
            ? `${selectedAudit.actor_email || "System"} · ${formatDateTime(selectedAudit.created_at)}`
            : undefined
        }
        headerBadge={selectedAudit ? <StatusBadge status={selectedAudit.status} /> : null}
      >
        {selectedAudit && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-3.5">
              <div>
                <div className="font-semibold text-[#6b7d73]">Action</div>
                <div className="mt-1 font-bold text-[#16261e]">{selectedAudit.action}</div>
              </div>
              <div>
                <div className="font-semibold text-[#6b7d73]">Resource</div>
                <div className="mt-1 font-mono text-[#16261e]">
                  {selectedAudit.resource_type} ({selectedAudit.resource_id.slice(0, 8)}…)
                </div>
              </div>
            </div>

            <div>
              <h3 className="mb-1.5 font-bold text-[#2b3d33]">Before</h3>
              <pre className="max-h-56 overflow-auto rounded-xl border border-[#e8efeb] bg-[#fbfcfb] p-3 font-mono text-[11px] text-[#35463b]">
                {selectedAudit.before_json
                  ? JSON.stringify(selectedAudit.before_json, null, 2)
                  : "— (none)"}
              </pre>
            </div>

            <div>
              <h3 className="mb-1.5 font-bold text-[#2b3d33]">After</h3>
              <pre className="max-h-56 overflow-auto rounded-xl border border-[#e8efeb] bg-[#fbfcfb] p-3 font-mono text-[11px] text-[#35463b]">
                {selectedAudit.after_json
                  ? JSON.stringify(selectedAudit.after_json, null, 2)
                  : "— (none)"}
              </pre>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
