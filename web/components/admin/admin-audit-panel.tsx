"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useAdminAuditLogs } from "@/hooks/use-admin-queries";
import { Button, Card, Input, LoadError, PageHeader } from "../ui/primitives";
import { DataTable, type DataTableColumn } from "../ui/data-table";
import { CustomSelect } from "../ui/custom-select";
import {
  adminExportAuditLogsCsv,
  type AuditLogItem,
} from "../../lib/api/client";
import {
  formatDateTime,
  formatRoleLabel,
  getStatusPillStyle,
} from "./admin-types";

interface AdminAuditPanelProps {
  accessToken: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AdminAuditPanel({
  accessToken,
  onNotify,
}: AdminAuditPanelProps) {
  const [exporting, setExporting] = useState(false);
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  function update(change: Partial<typeof emptyFilters>) {
    setOffset(0);
    setFilters((prev) => ({ ...prev, ...change }));
  }
  const { resourceType, eventType, actor, status, start, end, mine } = filters;
  const actorText = actor.trim();
  const invalid = Boolean(start && end && start > end);
  const params = {
    resource_type: resourceType,
    event_type: eventType.trim(),
    mine,
    firm: filters.firm.trim(),
    country: filters.country,
    actor: mine ? undefined : actorText,
    status,
    from: start ? boundary(start) : undefined,
    until: end ? boundary(end, true) : undefined,
  };
  const audit = useAdminAuditLogs(invalid ? null : accessToken, {
    ...params,
    offset,
    limit: pageSize,
  });
  const rows = audit.data?.audit_logs ?? [];

  async function handleExportCsv() {
    setExporting(true);
    try {
      const blob = await adminExportAuditLogsCsv(accessToken, params);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `bookkeeper-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify("Audit log CSV exported.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "CSV export failed.", true);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section>
      <PageHeader
        title="Platform audit log"
        subtitle="Review account activity across all firms. CSV exports include all matching events in UTC."
        actions={
          <Button
            disabled={exporting || invalid}
            onClick={() => void handleExportCsv()}
          >
            <Download size={14} /> {exporting ? "Exporting..." : "Export CSV"}
          </Button>
        }
      />
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button
            aria-pressed={mine}
            variant={mine ? "primary" : "secondary"}
            onClick={() => update({ mine: !mine, actor: "" })}
          >
            My Activity
          </Button>
          <Button variant="secondary" onClick={() => update({ eventType: "AUTH.LOGIN", status: "failed", resourceType: "users" })}>
            Failed sign-ins
          </Button>
          <Button variant="secondary" onClick={() => update({ eventType: "PASSWORD_RESET", country: "", status: "", resourceType: "users" })}>
            Password resets
          </Button>
          <Button variant="ghost" onClick={() => update(emptyFilters)}>
            Clear filters
          </Button>
        </div>
        <div className="mb-4 grid items-end gap-3 border-y border-emerald-950/10 py-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="grid min-w-0 gap-1.5 text-xs font-medium">
            Actor
            <Input
              aria-label="Actor email or ID"
              disabled={mine}
              placeholder={mine ? "My Activity" : "Email or user ID"}
              value={actor}
              onChange={(e) => update({ actor: e.target.value })}
            />
          </label>
          <div className="grid min-w-0 gap-1.5 text-xs font-medium">
            <span>Organization</span>
          <Input aria-label="Firm or tenant" placeholder="Firm, business or branch"
            value={filters.firm} onChange={e => update({ firm: e.target.value })} />
          </div>
          <div className="grid min-w-0 gap-1.5 text-xs font-medium">
            <span>Event</span>
          <Input
            aria-label="Filter by event"
            placeholder="e.g. AUTH.LOGIN"
            value={eventType}
            onChange={(e) => update({ eventType: e.target.value })}
          />
          </div>
          <div className="grid min-w-0 gap-1.5 text-xs font-medium">
            <span>Status</span>
          <CustomSelect
            variant="form"
            ariaLabel="Filter by status"
            value={status}
            onChange={(status) => update({ status })}
            options={[
              { value: "", label: "All statuses" },
              { value: "success", label: "Success" },
              { value: "failed", label: "Failed" },
              { value: "pending", label: "Pending" },
            ]}
          />
          </div>
          <div className="grid min-w-0 gap-1.5 text-xs font-medium">
            <span>Resource</span>
          <CustomSelect
            variant="form"
            ariaLabel="Filter by resource type"
            value={resourceType}
            options={[
              { value: "", label: "All resources" },
              { value: "users", label: "User" },
              { value: "tenants", label: "Tenant / Firm" },
              { value: "subscriptions", label: "Subscription" },
              { value: "subscription_payments", label: "Payments" },
              { value: "journal_entry", label: "Journal" },
            ]}
            onChange={(resourceType) => update({ resourceType })}
          />
          </div>
          <label className="grid min-w-0 gap-1.5 text-xs font-medium">
            Sign-in country
            <Input placeholder="Country code, e.g. LK" maxLength={2} value={filters.country}
              onChange={e => update({ country: e.target.value.replace(/[^a-z]/gi, "").toUpperCase() })} />
          </label>
          <label className="grid min-w-0 gap-1.5 text-xs font-medium">
            From
            <Input
              type="date"
              value={start}
              onChange={(e) => update({ start: e.target.value })}
            />
          </label>
          <label className="grid min-w-0 gap-1.5 text-xs font-medium">
            Through
            <Input
              type="date"
              value={end}
              onChange={(e) => update({ end: e.target.value })}
            />
          </label>
        </div>
        <p className="mb-3 text-xs text-slate-500">
          Countries are IP estimates. A VPN or mobile network can change the result. Times are local.
        </p>
        {invalid ? (
          <p role="alert">The end date must be on or after the start date.</p>
        ) : audit.isError ? (
          <LoadError resource="audit logs" retry={() => void audit.refetch()} />
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            loading={audit.isLoading}
            pageSize={pageSize}
            emptyTitle="No matching audit events"
            emptyDescription="Try clearing the filters."
          />
        )}
        {!invalid &&
          !audit.isError &&
          (offset > 0 || audit.data?.has_more) && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <Button
                disabled={!offset || audit.isLoading}
                onClick={() => setOffset(offset - pageSize)}
              >
                Previous
              </Button>
              <span aria-live="polite" className="text-sm">
                Page {offset / pageSize + 1}
              </span>
              <Button
                disabled={!audit.data?.has_more}
                onClick={() => setOffset(offset + pageSize)}
              >
                Next
              </Button>
            </div>
          )}
      </Card>
    </section>
  );
}

const pageSize = 20;
const emptyFilters = {
  eventType: "",
  resourceType: "",
  country: "",
  firm: "",
  actor: "",
  status: "",
  start: "",
  end: "",
  mine: false,
};
function boundary(day: string, exclusive = false) {
  const date = new Date(day + "T00:00:00");
  if (exclusive) date.setDate(date.getDate() + 1);
  return date.toISOString();
}

const regions = new Intl.DisplayNames(["en"], { type: "region" });
function isPrivateIP(ip?: string) {
  if (!ip) return false;
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|::1|localhost)/i.test(ip.trim());
}
function countryName(code?: string, ip?: string) {
  if (code && /^[A-Z]{2}$/.test(code)) return regions.of(code) || code;
  if (isPrivateIP(ip)) return "Local network";
  return "Unavailable";
}

function Origin({ item }: { item: AuditLogItem }) {
  const changed = item.country && item.previous_country && item.country !== item.previous_country;
  const login = item.event_type.startsWith("AUTH.LOGIN");
  if (!item.ip_address && !item.user_agent && !item.country) {
    return <span className="text-xs text-slate-500">Not recorded</span>;
  }
  const meta = item.metadata ?? {};
  const lat = typeof meta.geo_lat === "number" ? meta.geo_lat : null;
  const lng = typeof meta.geo_lng === "number" ? meta.geo_lng : null;
  const city = typeof meta.geo_city === "string" ? meta.geo_city : "";
  const isGps = meta.geo_source === "gps";
  const label = city && item.country ? `${city}, ${countryName(item.country, item.ip_address)}` : countryName(item.country, item.ip_address);
  const mapUrl =
    lat !== null && lng !== null
      ? `https://www.google.com/maps?q=${lat},${lng}`
      : item.country && /^[A-Z]{2}$/.test(item.country)
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label)}`
        : null;

  return (
    <div className="min-w-28 text-xs">
      {login && (
        <div className="flex flex-wrap items-center gap-1.5 font-medium text-[#16261e]">
          <span>{label}</span>
          {isGps && (
            <span className="rounded bg-[#effaf4] px-1.5 py-0.5 text-[10px] font-bold text-[#056b4b]">
              GPS
            </span>
          )}
          {mapUrl && (
            <a
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-semibold text-[#07865e] no-underline hover:underline"
            >
              Map ↗
            </a>
          )}
        </div>
      )}
      {changed && (
        <div className="my-1 rounded-md bg-amber-50 px-2 py-1 text-amber-900">
          Changed from {countryName(item.previous_country)}
        </div>
      )}
      {item.user_agent ? (
        <details className="max-w-52 whitespace-normal break-words text-slate-600">
          <summary className="cursor-pointer break-all">{item.ip_address || "Browser details"}</summary>
          <p className="mt-1">{item.user_agent}</p>
        </details>
      ) : item.ip_address}
    </div>
  );
}

const columns: DataTableColumn<AuditLogItem>[] = [
  {
    header: "Timestamp",
    enableSorting: false,
    accessorKey: "created_at",
    cell: ({ row }) => (
      <span className="whitespace-nowrap">
        {formatDateTime(row.original.created_at)}
      </span>
    ),
  },
  {
    header: "Event",
    enableSorting: false,
    accessorKey: "event_type",
    cell: ({ row }) => (
      <code className="block max-w-44 whitespace-normal break-words text-xs">{row.original.event_type}</code>
    ),
  },
  {
    header: "Actor",
    enableSorting: false,
    accessorKey: "actor_email",
    cell: ({ row }) => (
      <>
        <strong>{row.original.actor_email || "system"}</strong>
        <div className="text-xs text-[#6b7d73]">
          {row.original.actor_role ? formatRoleLabel(row.original.actor_role) : "Unverified / system"}
        </div>
      </>
    ),
  },
  {
    header: "Organization",
    enableSorting: false,
    accessorKey: "tenant_id",
    cell: ({ row: { original: a } }) => (
      <div title={a.tenant_id}>{a.tenant_name || a.tenant_id}
        {a.firm_name && a.firm_name !== a.tenant_name && <div className="text-xs">{a.firm_name}</div>}
      </div>
    ),
  },
  {
    header: "Origin",
    enableSorting: false,
    accessorKey: "ip_address",
    cell: ({ row }) => <Origin item={row.original} />,
  },
  {
    header: "Resource",
    enableSorting: false,
    accessorKey: "resource_type",
    cell: ({ row }) => (
      <>
        <span className="capitalize">{row.original.resource_type} · {row.original.action.toLowerCase()}</span>
        {row.original.resource_id && (
          <code className="block text-xs" title={row.original.resource_id}>
            {row.original.resource_id.slice(0, 8)}…
          </code>
        )}
      </>
    ),
  },

  {
    header: "Status",
    enableSorting: false,
    accessorKey: "status",
    cell: ({ row }) => (
      <span
        className="rounded-full px-2 py-1 text-xs font-semibold"
        style={getStatusPillStyle(row.original.status)}
      >
        {row.original.status}
      </span>
    ),
  },
];
