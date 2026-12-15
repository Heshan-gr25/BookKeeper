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
    <div className="space-y-5">
      <div>
        <h1 className="m-0 text-xl font-bold tracking-tight text-[#16261e]">
          Security &amp; Access
        </h1>
        <p className="mt-1 text-xs text-[#6b7d73]">
          Manage your backoffice session, password, two-factor authentication, and active devices.
        </p>
      </div>

      {/* Row 1: Session & Change Password */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section style={adminCardStyle} className="flex flex-col justify-between">
          <div>
            <div className="mb-4 flex items-center gap-2">
              <ShieldCheck size={18} color="#07865e" className="shrink-0" />
              <h2 className="m-0 text-[15.5px] font-bold text-[#16261e]">
                Active Backoffice Session
              </h2>
            </div>

            <dl className="m-0 grid gap-3 text-[13.5px]">
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Account Email</dt>
                <dd className="m-0 font-semibold text-[#16261e]">{user.email}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Role</dt>
                <dd className="m-0 font-semibold text-[#0b6e4f]">{formatRoleLabel(user.role)}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Tenant Scope</dt>
                <dd className="m-0 font-semibold text-[#16261e]">
                  {tenant?.name ?? "Book-Keeper Platform"} ({tenant?.domain ?? "platform"})
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Backend API</dt>
                <dd className="m-0 font-mono text-[12.5px] text-[#2b3d33]">
                  {appConfig.apiUrl}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#6b7d73]">Service Health</dt>
                <dd className="m-0 flex items-center gap-2">
                  <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, ...getStatusPillStyle(health?.status ?? "offline") }}>
                    {health ? `${health.status.toUpperCase()} · ${health.env}` : "Unreachable"}
                  </span>
                </dd>
              </div>
              {health?.timestamp && (
                <div className="flex items-center justify-between gap-4 text-xs text-[#6b7d73]">
                  <dt>Last Checked</dt>
                  <dd className="m-0">{formatDateTime(health.timestamp)}</dd>
                </div>
              )}
            </dl>
          </div>
        </section>

        <section style={adminCardStyle}>
          <div className="mb-4 flex items-center gap-2">
            <KeyRound size={18} color="#07865e" className="shrink-0" />
            <h2 className="m-0 text-[15.5px] font-bold text-[#16261e]">
              Change Password
            </h2>
          </div>

          <form onSubmit={(e) => { void handleChangePassword(e); }} className="grid gap-3.5">
            <div className="grid gap-1.5">
              <label htmlFor="sec-current-pw" className="text-[12.5px] font-semibold text-[#2b3d33]">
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
                  className="inline-flex cursor-pointer border-0 bg-transparent p-1 text-[#6b7d73]"
                >
                  {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="grid gap-1.5">
              <label htmlFor="sec-new-pw" className="text-[12.5px] font-semibold text-[#2b3d33]">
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
                  className="inline-flex cursor-pointer border-0 bg-transparent p-1 text-[#6b7d73]"
                >
                  {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="grid gap-1.5">
              <label htmlFor="sec-confirm-pw" className="text-[12.5px] font-semibold text-[#2b3d33]">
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

            <Button type="submit" variant="primary" disabled={saving} className="mt-1 w-full">
              {saving ? "Updating password..." : "Update password"}
            </Button>
          </form>
        </section>
      </div>

      {/* Row 2: Two-Factor Authentication & Active Sessions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Two-Factor Authentication (TOTP 2FA) */}
        <section style={adminCardStyle} className="flex flex-col justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <Smartphone size={18} color="#07865e" className="shrink-0" />
              <h2 className="m-0 text-[15.5px] font-bold text-[#16261e]">
                Two-Factor Authentication (TOTP 2FA)
              </h2>
            </div>
            <p className="m-0 text-xs leading-relaxed text-[#6b7d73]">
              Protect high-privilege Product Owner and Firm Admin accounts with time-based one-time
              passcodes from Google Authenticator, Authy, or 1Password.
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
                  <Button type="submit" variant="primary" disabled={mfaBusy} className="whitespace-nowrap">
                    Verify &amp; Enable 2FA
                  </Button>
                </div>
              </form>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-t border-[#f1f5f3] pt-4">
            <Button size="sm" variant="primary" disabled={mfaBusy} onClick={() => void handleSetupMFA()} className="whitespace-nowrap">
              Configure 2FA
            </Button>
            <Button size="sm" variant="danger" disabled={mfaBusy} onClick={() => void handleDisableMFA()} className="whitespace-nowrap">
              Disable 2FA
            </Button>
          </div>
        </section>

        {/* Active Sessions & Sign Out All Devices */}
        <section style={adminCardStyle}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="m-0 text-[15.5px] font-bold text-[#16261e]">
                Active Sessions ({sessions.length})
              </h2>
              <p className="mt-0.5 text-xs text-[#6b7d73]">
                Revoke individual sessions or sign out every device immediately.
              </p>
            </div>
            <Button size="sm" variant="danger" onClick={() => void handleLogoutAll()} className="whitespace-nowrap">
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              Sign out all devices
            </Button>
          </div>

          {loadingSessions ? (
            <div className="h-14 animate-pulse rounded-xl bg-[#eff4f1]" />
          ) : sessions.length === 0 ? (
            <p className="m-0 text-xs text-[#6b7d73]">No active refresh sessions found.</p>
          ) : (
            <div className="max-h-[260px] space-y-2 overflow-y-auto pr-1">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#e8efeb] bg-[#fbfcfb] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <code className="font-mono font-semibold text-[#16261e]">{s.id.slice(0, 8)}…</code>
                      <span className="text-[#6b7d73]">Started {formatDateTime(s.created_at)}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#829089]">
                      Expires {formatDateTime(s.expires_at)}
                    </div>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => void handleRevokeSession(s.id)} className="shrink-0 whitespace-nowrap">
                    <Trash2 className="h-3.5 w-3.5 text-[#b91c1c]" />
                    Revoke
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
