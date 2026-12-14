"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { changePassword, type AuthTenant, type AuthUser, type HealthResponse } from "../../lib/api/client";
import { appConfig } from "../../lib/config";
import { adminCardStyle, formatDateTime, formatRoleLabel, getStatusPillStyle } from "./admin-types";

interface AdminSecurityPanelProps {
  accessToken: string;
  user: AuthUser;
  tenant: AuthTenant | null;
  health: HealthResponse | null;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AdminSecurityPanel({ accessToken, user, tenant, health, onNotify }: AdminSecurityPanelProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentPassword || !newPassword) {
      onNotify("Enter your current password and a new password.", true);
      return;
    }
    if (newPassword.length < 8) {
      onNotify("New password must be at least 8 characters.", true);
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify("New password and confirmation do not match.", true);
      return;
    }
    setSaving(true);
    try {
      await changePassword(accessToken, currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onNotify("Password updated successfully.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not change password.", true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
      <section style={adminCardStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
          <ShieldCheck size={18} color="#07865e" />
          <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
            Active Backoffice Session
          </h2>
        </div>

        <dl style={{ display: "grid", gap: 12, margin: 0, fontSize: 13.5 }}>
          <div style={{ display: "flex", justifyContent: "space-between", paddingBottom: 10, borderBottom: "1px solid #f1f5f3" }}>
            <dt style={{ color: "#6b7d73" }}>Account Email</dt>
            <dd style={{ margin: 0, fontWeight: 600, color: "#16261e" }}>{user.email}</dd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", paddingBottom: 10, borderBottom: "1px solid #f1f5f3" }}>
            <dt style={{ color: "#6b7d73" }}>Role</dt>
            <dd style={{ margin: 0, fontWeight: 600, color: "#0b6e4f" }}>{formatRoleLabel(user.role)}</dd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", paddingBottom: 10, borderBottom: "1px solid #f1f5f3" }}>
            <dt style={{ color: "#6b7d73" }}>Tenant Scope</dt>
            <dd style={{ margin: 0, fontWeight: 600, color: "#16261e" }}>
              {tenant?.name ?? "Book-Keeper Platform"} ({tenant?.domain ?? "platform"})
            </dd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", paddingBottom: 10, borderBottom: "1px solid #f1f5f3" }}>
            <dt style={{ color: "#6b7d73" }}>Backend API</dt>
            <dd style={{ margin: 0, fontFamily: "monospace", fontSize: 12.5, color: "#2b3d33" }}>
              {appConfig.apiUrl}
            </dd>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <dt style={{ color: "#6b7d73" }}>Service Health</dt>
            <dd style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, ...getStatusPillStyle(health?.status ?? "offline") }}>
                {health ? `${health.status.toUpperCase()} · ${health.env}` : "Unreachable"}
              </span>
            </dd>
          </div>
          {health?.timestamp && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6b7d73" }}>
              <dt>Last Checked</dt>
              <dd style={{ margin: 0 }}>{formatDateTime(health.timestamp)}</dd>
            </div>
          )}
        </dl>
      </section>

      <section style={adminCardStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
          <KeyRound size={18} color="#07865e" />
          <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
            Change Password
          </h2>
        </div>

        <form onSubmit={(e) => { void handleChangePassword(e); }} style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "grid", gap: 5 }}>
            <label htmlFor="sec-current-pw" style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>
              Current Password
            </label>
            <div className="auth-input-wrap">
              <input
                id="sec-current-pw"
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
              />
              <button
                type="button"
                aria-label={showCurrent ? "Hide password" : "Show password"}
                onClick={() => setShowCurrent((v) => !v)}
                style={{ background: "none", border: 0, padding: 4, cursor: "pointer", color: "#6b7d73", display: "inline-flex" }}
              >
                {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gap: 5 }}>
            <label htmlFor="sec-new-pw" style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>
              New Password (min 8 characters)
            </label>
            <div className="auth-input-wrap">
              <input
                id="sec-new-pw"
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
              />
              <button
                type="button"
                aria-label={showNew ? "Hide password" : "Show password"}
                onClick={() => setShowNew((v) => !v)}
                style={{ background: "none", border: 0, padding: 4, cursor: "pointer", color: "#6b7d73", display: "inline-flex" }}
              >
                {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gap: 5 }}>
            <label htmlFor="sec-confirm-pw" style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>
              Confirm New Password
            </label>
            <div className="auth-input-wrap">
              <input
                id="sec-confirm-pw"
                type={showNew ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            style={{
              height: 40,
              borderRadius: 9,
              border: 0,
              background: "#07865e",
              color: "#fff",
              fontSize: 13.5,
              fontWeight: 600,
              cursor: saving ? "not-allowed" : "pointer",
              opacity: saving ? 0.7 : 1,
            }}
          >
            {saving ? "Updating password..." : "Update password"}
          </button>
        </form>
      </section>
    </div>
  );
}
