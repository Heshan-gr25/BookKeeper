"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, LogOut, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { changePassword, type AuthTenant, type AuthUser, type HealthResponse } from "../../lib/api/client";
import { appConfig } from "../../lib/config";
import { Button, Input } from "../ui/primitives";
import { adminCardStyle, formatDateTime, formatRoleLabel, getStatusPillStyle } from "./admin-types";

interface ActiveSessionRow {
  id: string;
  created_at: string;
  expires_at: string;
}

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

  // TOTP MFA state
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaUri, setMfaUri] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  // Active sessions state
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/sessions`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "include",
      });
      if (res.ok) {
        const data = (await res.json()) as { sessions?: ActiveSessionRow[] };
        setSessions(data.sessions ?? []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingSessions(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function handleSetupMFA() {
    setMfaBusy(true);
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/mfa/setup`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "include",
      });
      if (!res.ok) throw new Error("Could not initialize 2FA.");
      const data = (await res.json()) as { secret: string; otpauth_uri: string };
      setMfaSecret(data.secret);
      setMfaUri(data.otpauth_uri);
      onNotify("Add the secret key to Google Authenticator or Authy, then enter the 6-digit code.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to set up 2FA.", true);
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleEnableMFA(e: FormEvent) {
    e.preventDefault();
    setMfaBusy(true);
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/mfa/enable`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ code: mfaCode.trim() }),
      });
      if (!res.ok) throw new Error("Invalid 6-digit code. Please try again.");
      setMfaSecret("");
      setMfaUri("");
      setMfaCode("");
      onNotify("Two-factor authentication (TOTP) enabled.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to enable 2FA.", true);
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleDisableMFA() {
    setMfaBusy(true);
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/mfa/disable`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "include",
      });
      if (!res.ok) throw new Error("Could not disable 2FA.");
      onNotify("Two-factor authentication disabled.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to disable 2FA.", true);
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleRevokeSession(id: string) {
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/sessions/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to revoke session.");
      onNotify("Session revoked.");
      await loadSessions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to revoke session.", true);
    }
  }

  async function handleLogoutAll() {
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/logout-all`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to sign out all devices.");
      onNotify("Signed out all active devices.");
      await loadSessions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to sign out all devices.", true);
    }
  }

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

      {/* Two-Factor Authentication (TOTP 2FA) */}
      <section style={adminCardStyle}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#07865e]" />
            <h2 className="m-0 text-[15.5px] font-bold text-[#16261e]">
              Two-Factor Authentication (TOTP 2FA)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="primary" disabled={mfaBusy} onClick={() => void handleSetupMFA()}>
              Configure 2FA
            </Button>
            <Button size="sm" variant="danger" disabled={mfaBusy} onClick={() => void handleDisableMFA()}>
              Disable 2FA
            </Button>
          </div>
        </div>
        <p className="m-0 text-xs text-[#6b7d73]">
          Protect high-privilege Product Owner and Firm Admin accounts with Google Authenticator or Authy.
        </p>

        {mfaSecret && (
          <form onSubmit={(e) => void handleEnableMFA(e)} className="mt-4 space-y-3 rounded-xl border border-[#dfeee5] bg-[#f6fbf8] p-4">
            <div className="text-xs text-[#2b3d33]">
              <strong>Setup Secret Key:</strong>{" "}
              <code className="rounded bg-white px-2 py-0.5 font-mono text-[#0b6e4f]">{mfaSecret}</code>
            </div>
            {mfaUri && (
              <div className="truncate text-[11px] text-[#6b7d73]">
                URI: <code>{mfaUri}</code>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="Enter 6-digit code"
                maxLength={6}
                className="max-w-[200px]"
                required
              />
              <Button type="submit" variant="primary" disabled={mfaBusy}>
                Verify &amp; Enable 2FA
              </Button>
            </div>
          </form>
        )}
      </section>

      {/* Active Sessions & Sign Out All Devices */}
      <section style={adminCardStyle}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-[15.5px] font-bold text-[#16261e]">
              Active Sessions ({sessions.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#6b7d73]">
              Revoke individual sessions or sign out every device immediately.
            </p>
          </div>
          <Button size="sm" variant="danger" onClick={() => void handleLogoutAll()}>
            <LogOut className="h-3.5 w-3.5" />
            Sign out all devices
          </Button>
        </div>

        {loadingSessions ? (
          <div className="h-14 animate-pulse rounded-xl bg-[#eff4f1]" />
        ) : sessions.length === 0 ? (
          <p className="m-0 text-xs text-[#6b7d73]">No active refresh sessions found.</p>
        ) : (
          <div className="space-y-2">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e8efeb] bg-[#fbfcfb] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <code className="font-mono text-[#16261e]">{s.id.slice(0, 8)}…</code>
                  <span className="ml-2 text-[#6b7d73]">
                    Started {formatDateTime(s.created_at)} · Expires {formatDateTime(s.expires_at)}
                  </span>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void handleRevokeSession(s.id)}>
                  <Trash2 className="h-3.5 w-3.5 text-[#b91c1c]" />
                  Revoke
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
