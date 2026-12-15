"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, ScrollText } from "lucide-react";
import { CustomSelect } from "../ui/custom-select";
import {
  adminExportAuditLogsCsv,
  adminListAuditLogs,
  type AuditLogItem,
} from "../../lib/api/client";
import {
  adminCardStyle,
  adminInputStyle,
  adminTableHeaderStyle,
  formatDateTime,
  formatRoleLabel,
  getStatusPillStyle,
} from "./admin-types";

interface AdminAuditPanelProps {
  accessToken: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AdminAuditPanel({ accessToken, onNotify }: AdminAuditPanelProps) {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [eventType, setEventType] = useState("");
  const [resourceType, setResourceType] = useState("");

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminListAuditLogs(accessToken, {
        event_type: eventType.trim() || undefined,
        resource_type: resourceType.trim() || undefined,
        limit: 100,
      });
      setLogs(res.audit_logs ?? []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load audit logs.", true);
    } finally {
      setLoading(false);
    }
  }, [accessToken, eventType, resourceType, onNotify]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  async function handleExportCsv() {
    setExporting(true);
    try {
      const blob = await adminExportAuditLogsCsv(accessToken, {
        event_type: eventType.trim() || undefined,
        resource_type: resourceType.trim() || undefined,
      });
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
    <section style={adminCardStyle}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <ScrollText size={18} color="#07865e" />
          <div>
            <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
              Immutable Audit Trail ({logs.length})
            </h2>
            <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "#5c6f64" }}>
              Append-only security and compliance log stored in PostgreSQL.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <CustomSelect
            ariaLabel="Filter by resource type"
            value={resourceType}
            options={[
              { value: "", label: "All resources" },
              { value: "user", label: "User" },
              { value: "tenant", label: "Tenant / Firm" },
              { value: "subscription", label: "Subscription" },
              { value: "approval", label: "Approval" },
              { value: "journal", label: "Journal" },
            ]}
            onChange={setResourceType}
            align="right"
            variant="toolbar"
          />
          <input
            type="text"
            placeholder="Filter event (e.g. auth.login)"
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            style={{ ...adminInputStyle, width: 200 }}
          />
          <button
            type="button"
            onClick={() => void loadLogs()}
            style={{
              height: 40,
              padding: "0 12px",
              borderRadius: 9,
              border: "1px solid #dce5e0",
              background: "#fff",
              color: "#2b3d33",
              fontSize: 13,
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportCsv()}
            style={{
              height: 40,
              padding: "0 14px",
              borderRadius: 9,
              border: 0,
              background: "#07865e",
              color: "#fff",
              fontSize: 13,
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              cursor: exporting ? "not-allowed" : "pointer",
            }}
          >
            <Download size={14} /> {exporting ? "Exporting..." : "Export CSV"}
          </button>
        </div>
      </div>

      {loading ? (
        <p style={{ margin: 0, fontSize: 13.5, color: "#5c6f64" }}>Loading audit logs...</p>
      ) : logs.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13.5, color: "#5c6f64" }}>
          No audit events match the current filter.
        </p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
            <thead>
              <tr style={adminTableHeaderStyle}>
                <th style={{ padding: "10px" }}>Timestamp</th>
                <th style={{ padding: "10px" }}>Event</th>
                <th style={{ padding: "10px" }}>Actor</th>
                <th style={{ padding: "10px" }}>Resource</th>
                <th style={{ padding: "10px" }}>Action</th>
                <th style={{ padding: "10px" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((item) => (
                <tr key={item.id} style={{ borderBottom: "1px solid #f1f5f3", fontSize: 13 }}>
                  <td style={{ padding: "11px 10px", color: "#5c6f64", whiteSpace: "nowrap" }}>
                    {formatDateTime(item.created_at)}
                  </td>
                  <td style={{ padding: "11px 10px" }}>
                    <code style={{ fontSize: 12, background: "#f2f5f3", padding: "2px 7px", borderRadius: 6, color: "#16261e" }}>
                      {item.event_type}
                    </code>
                  </td>
                  <td style={{ padding: "11px 10px" }}>
                    <div style={{ fontWeight: 600, color: "#16261e" }}>{item.actor_email || "system"}</div>
                    <div style={{ fontSize: 11.5, color: "#6b7d73" }}>{formatRoleLabel(item.actor_role || "system")}</div>
                  </td>
                  <td style={{ padding: "11px 10px", color: "#2b3d33" }}>
                    <span style={{ textTransform: "capitalize" }}>{item.resource_type}</span>
                    {item.resource_id && (
                      <span style={{ display: "block", fontFamily: "monospace", fontSize: 11.5, color: "#6b7d73" }}>
                        {item.resource_id.slice(0, 8)}…
                      </span>
                    )}
                  </td>
                  <td style={{ padding: "11px 10px", fontWeight: 600, fontSize: 12, color: "#2b3d33" }}>
                    {item.action}
                  </td>
                  <td style={{ padding: "11px 10px" }}>
                    <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 600, ...getStatusPillStyle(item.status) }}>
                      {item.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
