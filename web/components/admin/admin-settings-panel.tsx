"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  Database,
  HardDrive,
  RefreshCw,
  Save,
  Settings,
  ShieldAlert,
} from "lucide-react";
import { appConfig } from "@/lib/config";
import { Button, Card, Input, PageHeader, StatusBadge } from "../ui/primitives";
import { formatDateTime } from "./admin-types";

interface SystemHealthPayload {
  status: string;
  timestamp: string;
  postgres: {
    status: string;
    latency_ms: number;
    acquired_conns: number;
    idle_conns: number;
    max_conns: number;
    migration_version: number;
  };
  runtime: {
    goroutines: number;
    alloc_mb: number;
    go_version: string;
  };
  backup: {
    last_backup_at?: string | null;
  };
}

interface SecurityAlertsPayload {
  failed_logins_24h: number;
  failed_logins_7d: number;
  locked_users: number;
  recent_alerts: Array<{
    id: string;
    event_type: string;
    actor_email: string;
    actor_role: string;
    status: string;
    created_at: string;
  }>;
}

interface PlatformSettingsPayload {
  default_vat_percent: string;
  default_billing_days: number;
  maintenance_mode: boolean;
  maintenance_message: string;
  broadcast_banner: string;
  last_backup_at?: string | null;
  updated_at?: string;
}

interface AdminSettingsPanelProps {
  accessToken: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AdminSettingsPanel({ accessToken, onNotify }: AdminSettingsPanelProps) {
  const [health, setHealth] = useState<SystemHealthPayload | null>(null);
  const [alerts, setAlerts] = useState<SecurityAlertsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [vatPercent, setVatPercent] = useState("15");
  const [billingDays, setBillingDays] = useState("30");
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [broadcastBanner, setBroadcastBanner] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${accessToken}` };
      const [hRes, aRes, sRes] = await Promise.all([
        fetch(`${appConfig.apiUrl}/api/v1/admin/system/health`, { headers, credentials: "include" }),
        fetch(`${appConfig.apiUrl}/api/v1/admin/security/alerts`, { headers, credentials: "include" }),
        fetch(`${appConfig.apiUrl}/api/v1/admin/settings`, { headers, credentials: "include" }),
      ]);
      if (hRes.ok) setHealth((await hRes.json()) as SystemHealthPayload);
      if (aRes.ok) setAlerts((await aRes.json()) as SecurityAlertsPayload);
      if (sRes.ok) {
        const data = (await sRes.json()) as { settings: PlatformSettingsPayload };
        if (data.settings) {
          setVatPercent(String(data.settings.default_vat_percent ?? "15"));
          setBillingDays(String(data.settings.default_billing_days ?? 30));
          setMaintenanceMode(Boolean(data.settings.maintenance_mode));
          setMaintenanceMessage(data.settings.maintenance_message ?? "");
          setBroadcastBanner(data.settings.broadcast_banner ?? "");
        }
      }
    } catch {
      onNotify("Could not load system diagnostics.", true);
    } finally {
      setLoading(false);
    }
  }, [accessToken, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function saveSettings(e: FormEvent, markBackupNow = false) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/admin/settings`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          default_vat_percent: vatPercent.trim() || "15",
          default_billing_days: Math.max(1, Number(billingDays) || 30),
          maintenance_mode: maintenanceMode,
          maintenance_message: maintenanceMessage.trim(),
          broadcast_banner: broadcastBanner.trim(),
          mark_backup_now: markBackupNow,
        }),
      });
      if (!res.ok) throw new Error("Failed to save platform settings.");
      onNotify(markBackupNow ? "Backup timestamp recorded." : "Platform settings saved.");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not save settings.", true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="System Health & Platform Settings"
        subtitle="Monitor PostgreSQL, runtime metrics, security alerts, backups, and global platform defaults."
        actions={
          <Button variant="secondary" onClick={() => void loadAll()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        }
      />

      {/* Live Diagnostics Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6b7d73]">PostgreSQL</span>
            <Database className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <StatusBadge status={health?.postgres.status ?? "active"} />
            <span className="text-xs font-semibold text-[#16261e]">
              {health ? `${health.postgres.latency_ms} ms` : "—"}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-[#6b7d73]">
            Migration v{health?.postgres.migration_version ?? "—"} · Pool{" "}
            {health ? `${health.postgres.acquired_conns}/${health.postgres.max_conns}` : "—"}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6b7d73]">API Runtime</span>
            <Activity className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-lg font-bold text-[#16261e]">
            {health ? `${health.runtime.alloc_mb} MB` : "—"}
          </div>
          <p className="mt-1 text-[11px] text-[#6b7d73]">
            {health ? `${health.runtime.goroutines} goroutines · ${health.runtime.go_version}` : "—"}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6b7d73]">Failed Logins (24h)</span>
            <ShieldAlert className="h-4 w-4 text-[#b45309]" />
          </div>
          <div className="mt-2 text-lg font-bold text-[#16261e]">
            {alerts?.failed_logins_24h ?? 0}
          </div>
          <p className="mt-1 text-[11px] text-[#6b7d73]">
            7d: {alerts?.failed_logins_7d ?? 0} · Locked accounts: {alerts?.locked_users ?? 0}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6b7d73]">Last Backup</span>
            <HardDrive className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-xs font-bold text-[#16261e]">
            {health?.backup.last_backup_at ? formatDateTime(health.backup.last_backup_at) : "Not recorded"}
          </div>
          <Button
            size="sm"
            variant="secondary"
            className="mt-2 h-7 text-[11px]"
            disabled={saving}
            onClick={(e) => void saveSettings(e as unknown as FormEvent, true)}
          >
            Mark snapshot verified
          </Button>
        </Card>
      </div>

      {/* Platform Settings & Broadcast Banner */}
      <Card>
        <div className="mb-4 flex items-center gap-2">
          <Settings className="h-4 w-4 text-[#07865e]" />
          <h2 className="text-[15px] font-bold text-[#16261e]">Global Defaults &amp; Announcements</h2>
        </div>

        {loading ? (
          <div className="h-32 animate-pulse rounded-xl bg-[#eff4f1]" />
        ) : (
          <form onSubmit={(e) => void saveSettings(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
                  Default VAT Rate (%)
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={vatPercent}
                  onChange={(e) => setVatPercent(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
                  Default Billing Period (days)
                </label>
                <Input
                  type="number"
                  min="1"
                  value={billingDays}
                  onChange={(e) => setBillingDays(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
                Broadcast Banner (shown to all firms)
              </label>
              <Input
                value={broadcastBanner}
                onChange={(e) => setBroadcastBanner(e.target.value)}
                placeholder="e.g. Scheduled maintenance Sunday 02:00–03:00 LKT"
              />
            </div>

            <div className="rounded-xl border border-[#e8efeb] bg-[#fbfcfb] p-3.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#16261e]">
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                  className="h-4 w-4 accent-[#07865e]"
                />
                Enable Maintenance Mode notice
              </label>
              {maintenanceMode && (
                <Input
                  className="mt-2.5"
                  value={maintenanceMessage}
                  onChange={(e) => setMaintenanceMessage(e.target.value)}
                  placeholder="Maintenance message for firms..."
                />
              )}
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={saving}>
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving..." : "Save Platform Settings"}
              </Button>
            </div>
          </form>
        )}
      </Card>

      {/* Recent Security Alerts */}
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[#16261e]">Recent Security Events</h2>
          <span className="text-xs text-[#6b7d73]">
            {alerts?.recent_alerts.length ?? 0} recent events
          </span>
        </div>
        {!alerts || alerts.recent_alerts.length === 0 ? (
          <p className="m-0 text-xs text-[#6b7d73]">No failed logins or security alerts recorded.</p>
        ) : (
          <div className="space-y-2">
            {alerts.recent_alerts.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e8efeb] bg-[#fbfcfb] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold text-[#16261e]">{a.event_type}</span>
                  <span className="ml-2 text-[#5c6f64]">{a.actor_email || "Unknown"}</span>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={a.status} />
                  <span className="text-[11px] text-[#6b7d73]">{formatDateTime(a.created_at)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
