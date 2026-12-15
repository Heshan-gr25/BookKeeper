"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import {
  changePassword,
  type AuthTenant,
  type AuthUser,
  type HealthResponse,
} from "../../lib/api/client";
import { appConfig } from "../../lib/config";
import { Button, Card, Input, PageHeader, StatusBadge } from "../ui/primitives";
import { formatDateTime, formatRoleLabel, getStatusPillStyle } from "./admin-types";

interface ActiveSessionRow {
  id: string;
  created_at: string;
  expires_at: string;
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

interface AdminSecurityPanelProps {
  accessToken: string;
  user: AuthUser;
  tenant: AuthTenant | null;
  health: HealthResponse | null;
  onNotify: (msg: string, isError?: boolean) => void;
}

type SecurityTab = "credentials" | "mfa" | "sessions" | "alerts";

function evaluatePasswordStrength(pw: string): {
  score: number;
  label: string;
  barColor: string;
  hasMinLen: boolean;
  hasMixedCase: boolean;
  hasNumberOrSymbol: boolean;
} {
  const hasMinLen = pw.length >= 8;
  const hasMixedCase = /[a-z]/.test(pw) && /[A-Z]/.test(pw);
  const hasNumberOrSymbol = /[0-9]/.test(pw) || /[^A-Za-z0-9]/.test(pw);
  const hasLongLen = pw.length >= 12;

  let score = 0;
  if (hasMinLen) score += 1;
  if (hasMixedCase) score += 1;
  if (hasNumberOrSymbol) score += 1;
  if (hasLongLen) score += 1;

  if (pw.length === 0) {
    return { score: 0, label: "", barColor: "#e2e8f0", hasMinLen, hasMixedCase, hasNumberOrSymbol };
  }
  if (score <= 1) {
    return { score: 1, label: "Weak", barColor: "#dc2626", hasMinLen, hasMixedCase, hasNumberOrSymbol };
  }
  if (score === 2) {
    return { score: 2, label: "Fair", barColor: "#d97706", hasMinLen, hasMixedCase, hasNumberOrSymbol };
  }
  if (score === 3) {
    return { score: 3, label: "Good", barColor: "#059669", hasMinLen, hasMixedCase, hasNumberOrSymbol };
  }
  return { score: 4, label: "Strong", barColor: "#07865e", hasMinLen, hasMixedCase, hasNumberOrSymbol };
}

function formatSecretBlocks(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

export function AdminSecurityPanel({
  accessToken,
  user,
  tenant,
  health,
  onNotify,
}: AdminSecurityPanelProps) {
  const [activeTab, setActiveTab] = useState<SecurityTab>("credentials");

  // Password form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // TOTP MFA state
  const [mfaEnabled, setMfaEnabled] = useState<boolean>(Boolean(user.mfa_enabled));
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaUri, setMfaUri] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [confirmDisableMfa, setConfirmDisableMfa] = useState(false);
  const [disableMfaPassword, setDisableMfaPassword] = useState("");

  // Active sessions state
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);

  // Platform security alerts state
  const [alerts, setAlerts] = useState<SecurityAlertsPayload | null>(null);
  const [loadingAlerts, setLoadingAlerts] = useState(false);
  const [alertSearch, setAlertSearch] = useState("");

  useEffect(() => {
    setMfaEnabled(Boolean(user.mfa_enabled));
  }, [user.mfa_enabled]);

  const loadSecurityData = useCallback(async () => {
    setLoadingSessions(true);
    setLoadingAlerts(true);
    try {
      const headers = { Authorization: `Bearer ${accessToken}` };
      const [sessionsRes, alertsRes] = await Promise.all([
        fetch(`${appConfig.apiUrl}/api/v1/auth/sessions`, { headers, credentials: "include" }),
        fetch(`${appConfig.apiUrl}/api/v1/admin/security/alerts`, { headers, credentials: "include" }),
      ]);
      if (sessionsRes.ok) {
        const data = (await sessionsRes.json()) as { sessions?: ActiveSessionRow[] };
        setSessions(data.sessions ?? []);
      }
      if (alertsRes.ok) {
        const data = (await alertsRes.json()) as SecurityAlertsPayload;
        setAlerts(data);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoadingSessions(false);
      setLoadingAlerts(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadSecurityData();
  }, [loadSecurityData]);

  const pwStrength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const filteredAlerts = useMemo(() => {
    const rows = alerts?.recent_alerts ?? [];
    const q = alertSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (a) =>
        a.actor_email.toLowerCase().includes(q) ||
        a.event_type.toLowerCase().includes(q) ||
        a.status.toLowerCase().includes(q)
    );
  }, [alerts, alertSearch]);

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
    setSavingPassword(true);
    try {
      await changePassword(accessToken, currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onNotify("Password updated successfully.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not change password.", true);
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleSetupMFA() {
    setMfaBusy(true);
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/mfa/setup`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "include",
      });
      if (!res.ok) throw new Error("Could not initialize 2FA setup.");
      const data = (await res.json()) as { secret: string; otpauth_uri: string };
      setMfaSecret(data.secret);
      setMfaUri(data.otpauth_uri);
      setMfaCode("");
      onNotify("Add the setup key to Google Authenticator or Authy, then verify the 6-digit code.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to initialize 2FA.", true);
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
      if (!res.ok) throw new Error("Invalid 6-digit verification code. Please try again.");
      setMfaEnabled(true);
      setMfaSecret("");
      setMfaUri("");
      setMfaCode("");
      onNotify("Two-factor authentication (TOTP) is now enabled.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to enable 2FA.", true);
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleDisableMFA() {
    if (!disableMfaPassword.trim()) {
      onNotify("Enter your current password to disable 2FA.", true);
      return;
    }
    setMfaBusy(true);
    try {
      const res = await fetch(`${appConfig.apiUrl}/api/v1/auth/mfa/disable`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ current_password: disableMfaPassword }),
      });
      if (!res.ok) throw new Error("Incorrect password. Could not disable 2FA.");
      setMfaEnabled(false);
      setConfirmDisableMfa(false);
      setDisableMfaPassword("");
      onNotify("Two-factor authentication has been disabled.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to disable 2FA.", true);
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleCopySecret() {
    if (!mfaSecret) return;
    try {
      await navigator.clipboard.writeText(mfaSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      onNotify("Could not copy to clipboard.", true);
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
      await loadSecurityData();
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
      setConfirmLogoutAll(false);
      onNotify("Signed out all active devices.");
      await loadSecurityData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to sign out all devices.", true);
    }
  }

  const tabs: Array<{ id: SecurityTab; label: string; badge?: string | number }> = [
    { id: "credentials", label: "Credentials & Session" },
    { id: "mfa", label: "Two-Factor Auth (2FA)", badge: mfaEnabled ? "On" : "Off" },
    { id: "sessions", label: "Active Devices", badge: sessions.length },
    { id: "alerts", label: "Security Alerts", badge: alerts?.failed_logins_24h ?? 0 },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Security & Access"
        subtitle="Manage your backoffice credentials, two-factor authentication, active devices, and platform security alerts."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadSecurityData()}
            disabled={loadingSessions || loadingAlerts}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingSessions || loadingAlerts ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        }
      />

      {/* Security Posture KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Two-Factor Auth</span>
            <Smartphone className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <StatusBadge status={mfaEnabled ? "active" : "pending"} />
            {!mfaEnabled && (
              <button
                type="button"
                onClick={() => setActiveTab("mfa")}
                className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-[#07865e] hover:underline"
              >
                Enable →
              </button>
            )}
          </div>
          <div className="mt-1.5 text-[11px] text-[#829089]">
            {mfaEnabled ? "Protected with TOTP app" : "Recommended for Product Owners"}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Active Sessions</span>
            <MonitorSmartphone className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#16261e]">
            {loadingSessions ? "…" : sessions.length}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">
            Signed-in browsers &amp; devices
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Failed Logins (24h)</span>
            <ShieldAlert
              className={`h-4 w-4 ${(alerts?.failed_logins_24h ?? 0) > 0 ? "text-[#d97706]" : "text-[#07865e]"}`}
            />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#16261e]">
            {loadingAlerts ? "…" : (alerts?.failed_logins_24h ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">
            Last 7 days: {alerts?.failed_logins_7d ?? 0} attempts
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Locked Accounts</span>
            <Lock
              className={`h-4 w-4 ${(alerts?.locked_users ?? 0) > 0 ? "text-[#dc2626]" : "text-[#07865e]"}`}
            />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#16261e]">
            {loadingAlerts ? "…" : (alerts?.locked_users ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">
            Auto-locked after repeated failures
          </div>
        </Card>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e8efeb] pb-2">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all duration-150 ${
                isActive
                  ? "border-[#07865e] bg-[#e9f6ef] text-[#056b4b]"
                  : "border-transparent bg-transparent text-[#53645b] hover:bg-[#f2f6f4] hover:text-[#16261e]"
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    isActive ? "bg-white text-[#07865e]" : "bg-[#edf2ef] text-[#53645b]"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Credentials & Session */}
      {activeTab === "credentials" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card className="p-5">
            <div className="mb-4 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#07865e]" />
              <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                Active Backoffice Session
              </h2>
            </div>

            <dl className="m-0 grid gap-3 text-[13px]">
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Account Email</dt>
                <dd className="m-0 font-semibold text-[#16261e]">{user.email}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Role</dt>
                <dd className="m-0 font-semibold text-[#0b6e4f]">
                  {formatRoleLabel(user.role)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Tenant Scope</dt>
                <dd className="m-0 font-semibold text-[#16261e]">
                  {tenant?.name ?? "Book-Keeper Platform"} ({tenant?.domain ?? "platform"})
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Backend API</dt>
                <dd className="m-0 font-mono text-xs text-[#2b3d33]">{appConfig.apiUrl}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-[#f1f5f3] pb-2.5">
                <dt className="text-[#6b7d73]">Service Health</dt>
                <dd className="m-0">
                  <span
                    style={{
                      padding: "3px 10px",
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 600,
                      ...getStatusPillStyle(health?.status ?? "offline"),
                    }}
                  >
                    {health ? `${health.status.toUpperCase()} · ${health.env}` : "Unreachable"}
                  </span>
                </dd>
              </div>
              {health?.timestamp && (
                <div className="flex items-center justify-between gap-4 text-xs text-[#6b7d73]">
                  <dt>Last Checked</dt>
                  <dd className="m-0 tabular-nums">{formatDateTime(health.timestamp)}</dd>
                </div>
              )}
            </dl>
          </Card>

          <Card className="p-5">
            <div className="mb-4 flex items-center gap-2">
              <KeyRound className="h-4 w-4 shrink-0 text-[#07865e]" />
              <h2 className="m-0 text-[15px] font-bold text-[#16261e]">Change Password</h2>
            </div>

            <form
              onSubmit={(e) => {
                void handleChangePassword(e);
              }}
              className="grid gap-3.5"
            >
              <div className="grid gap-1.5">
                <label
                  htmlFor="sec-current-pw"
                  className="text-xs font-semibold text-[#2b3d33]"
                >
                  Current Password
                </label>
                <div className="auth-input-wrap">
                  <input
                    id="sec-current-pw"
                    type={showCurrent ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="Enter current password"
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
                <label htmlFor="sec-new-pw" className="text-xs font-semibold text-[#2b3d33]">
                  New Password
                </label>
                <div className="auth-input-wrap">
                  <input
                    id="sec-new-pw"
                    type={showNew ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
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

                {/* Live Password Strength Meter */}
                {newPassword.length > 0 && (
                  <div className="mt-1 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4].map((seg) => (
                        <div
                          key={seg}
                          className="h-1.5 flex-1 rounded-full transition-colors duration-200"
                          style={{
                            background:
                              pwStrength.score >= seg ? pwStrength.barColor : "#e6ece8",
                          }}
                        />
                      ))}
                      <span
                        className="ml-1 text-[11px] font-semibold"
                        style={{ color: pwStrength.barColor }}
                      >
                        {pwStrength.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#6b7d73]">
                      <span className={pwStrength.hasMinLen ? "text-[#07865e]" : ""}>
                        {pwStrength.hasMinLen ? "✓" : "○"} 8+ chars
                      </span>
                      <span className={pwStrength.hasMixedCase ? "text-[#07865e]" : ""}>
                        {pwStrength.hasMixedCase ? "✓" : "○"} Upper &amp; lower
                      </span>
                      <span className={pwStrength.hasNumberOrSymbol ? "text-[#07865e]" : ""}>
                        {pwStrength.hasNumberOrSymbol ? "✓" : "○"} Number/symbol
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid gap-1.5">
                <label
                  htmlFor="sec-confirm-pw"
                  className="text-xs font-semibold text-[#2b3d33]"
                >
                  Confirm New Password
                </label>
                <div className="auth-input-wrap">
                  <input
                    id="sec-confirm-pw"
                    type={showNew ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                  />
                </div>
                {confirmPassword.length > 0 && !passwordsMatch && (
                  <span className="text-[11px] font-medium text-[#dc2626]">
                    Passwords do not match.
                  </span>
                )}
              </div>

              <Button
                type="submit"
                variant="primary"
                disabled={savingPassword}
                className="mt-1 w-full"
              >
                {savingPassword ? "Updating password..." : "Update Password"}
              </Button>
            </form>
          </Card>
        </div>
      )}

      {/* TAB 2: Two-Factor Authentication (TOTP 2FA) */}
      {activeTab === "mfa" && (
        <Card className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#f1f5f3] pb-5">
            <div className="max-w-xl">
              <div className="flex items-center gap-2.5">
                <Smartphone className="h-5 w-5 shrink-0 text-[#07865e]" />
                <h2 className="m-0 text-base font-bold text-[#16261e]">
                  Two-Factor Authentication (TOTP 2FA)
                </h2>
                <StatusBadge status={mfaEnabled ? "active" : "pending"} />
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#6b7d73]">
                Require a 6-digit rotating verification code from Google Authenticator, Authy, or
                1Password whenever signing into this high-privilege account.
              </p>
            </div>

            {!mfaEnabled && !mfaSecret && (
              <Button
                variant="primary"
                disabled={mfaBusy}
                onClick={() => void handleSetupMFA()}
                className="whitespace-nowrap"
              >
                Set up 2FA
              </Button>
            )}

            {mfaEnabled && !confirmDisableMfa && (
              <Button
                variant="danger"
                size="sm"
                disabled={mfaBusy}
                onClick={() => setConfirmDisableMfa(true)}
                className="whitespace-nowrap"
              >
                Disable 2FA
              </Button>
            )}
          </div>

          {mfaEnabled && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#cde8db] bg-[#effaf4] p-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#07865e]" />
                <div>
                  <div className="text-sm font-semibold text-[#134e3a]">
                    Two-factor authentication is active
                  </div>
                  <p className="mt-0.5 text-xs text-[#2b624d]">
                    Your account is protected with RFC 6238 TOTP verification on every sign-in.
                  </p>
                </div>
              </div>

              {confirmDisableMfa && (
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="password"
                    value={disableMfaPassword}
                    onChange={(e) => setDisableMfaPassword(e.target.value)}
                    placeholder="Current password"
                    className="h-8 max-w-[180px] text-xs"
                  />
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={mfaBusy || !disableMfaPassword}
                    onClick={() => void handleDisableMFA()}
                  >
                    Confirm Disable
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setConfirmDisableMfa(false);
                      setDisableMfaPassword("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          )}

          {!mfaEnabled && !mfaSecret && (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#fde68a] bg-[#fffbeb] p-4">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#d97706]" />
              <div>
                <div className="text-sm font-semibold text-[#92400e]">
                  2FA is not yet enabled on this account
                </div>
                <p className="mt-0.5 text-xs text-[#92400e]/80">
                  Product Owner and Firm Admin accounts can manage firms, subscriptions, and users.
                  Enable TOTP 2FA to protect against stolen credentials.
                </p>
              </div>
            </div>
          )}

          {mfaSecret && (
            <form
              onSubmit={(e) => void handleEnableMFA(e)}
              className="mt-5 space-y-5 rounded-xl border border-[#dfeee5] bg-[#f7fbf9] p-5"
            >
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-[#07865e]">
                  Step 1 · Add Secret Key to Authenticator App
                </div>
                <p className="m-0 text-xs text-[#53645b]">
                  Open Google Authenticator, Authy, or 1Password, choose <strong>Enter a setup key</strong>,
                  and paste the secret below:
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <code className="rounded-lg border border-[#d6e7dd] bg-white px-3.5 py-2 font-mono text-sm font-bold tracking-wider text-[#0b6e4f]">
                    {formatSecretBlocks(mfaSecret)}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleCopySecret()}
                  >
                    {copiedSecret ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#07865e]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Key
                      </>
                    )}
                  </Button>
                </div>
                {mfaUri && (
                  <div className="truncate pt-1 text-[11px] text-[#829089]">
                    Provisioning URI: <code>{mfaUri}</code>
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-[#e2efe7] pt-4">
                <div className="text-xs font-bold uppercase tracking-wider text-[#07865e]">
                  Step 2 · Verify 6-Digit Code
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Input
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    maxLength={6}
                    inputMode="numeric"
                    className="max-w-[180px] text-center font-mono text-base tracking-[0.3em]"
                    required
                  />
                  <Button type="submit" variant="primary" disabled={mfaBusy || mfaCode.length < 6}>
                    Verify &amp; Enable 2FA
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setMfaSecret("");
                      setMfaUri("");
                      setMfaCode("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </form>
          )}
        </Card>
      )}

      {/* TAB 3: Active Devices & Sessions */}
      {activeTab === "sessions" && (
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#f1f5f3] pb-4">
            <div>
              <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                Active Sessions ({sessions.length})
              </h2>
              <p className="mt-0.5 text-xs text-[#6b7d73]">
                Each active refresh token represents a signed-in browser or device. Revoke
                unfamiliar sessions immediately.
              </p>
            </div>

            {!confirmLogoutAll ? (
              <Button
                size="sm"
                variant="danger"
                disabled={sessions.length === 0}
                onClick={() => setConfirmLogoutAll(true)}
                className="whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                Sign out all devices
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#991b1b]">
                  Revoke all {sessions.length} sessions?
                </span>
                <Button size="sm" variant="danger" onClick={() => void handleLogoutAll()}>
                  Confirm
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setConfirmLogoutAll(false)}
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>

          {loadingSessions ? (
            <div className="space-y-2">
              <div className="h-14 animate-pulse rounded-xl bg-[#eff4f1]" />
              <div className="h-14 animate-pulse rounded-xl bg-[#eff4f1]" />
            </div>
          ) : sessions.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#6b7d73]">
              No active refresh sessions found.
            </div>
          ) : (
            <div className="divide-y divide-[#eef3f0]">
              {sessions.map((s, idx) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eff6f2] text-[#07865e]">
                      <MonitorSmartphone className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 text-xs">
                        <code className="font-mono font-semibold text-[#16261e]">
                          {s.id.slice(0, 8)}…{s.id.slice(-4)}
                        </code>
                        {idx === 0 && (
                          <span className="rounded-full bg-[#e9f6ef] px-2 py-0.5 text-[10px] font-semibold text-[#056b4b]">
                            Most recent
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11.5px] tabular-nums text-[#6b7d73]">
                        Started {formatDateTime(s.created_at)} · Expires{" "}
                        {formatDateTime(s.expires_at)}
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleRevokeSession(s.id)}
                    className="whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#b91c1c]" />
                    Revoke
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TAB 4: Platform Security Alerts */}
      {activeTab === "alerts" && (
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                Platform Security Alerts
              </h2>
              <p className="mt-0.5 text-xs text-[#6b7d73]">
                Failed authentication attempts, lockouts, and high-risk security events across all
                firms.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#829089]" />
                <Input
                  value={alertSearch}
                  onChange={(e) => setAlertSearch(e.target.value)}
                  placeholder="Filter by email or event..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Link
                href="/admin/audit"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce6e0] bg-white px-3 py-1.5 text-xs font-semibold text-[#16261e] no-underline transition-colors hover:bg-[#f4f8f6]"
              >
                Full Audit Log
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          {loadingAlerts ? (
            <div className="h-24 animate-pulse rounded-xl bg-[#eff4f1]" />
          ) : filteredAlerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#dce6e0] py-10 text-center">
              <CheckCircle2 className="h-6 w-6 text-[#07865e]" />
              <div className="mt-2 text-sm font-semibold text-[#16261e]">
                {alertSearch ? "No matching alerts" : "No security alerts recorded"}
              </div>
              <p className="mt-0.5 text-xs text-[#6b7d73]">
                {alertSearch
                  ? "Try clearing your search filter."
                  : "All login attempts and platform security checks are clear."}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#eef3f0]">
              {filteredAlerts.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <StatusBadge status={ev.status || "failed"} />
                    <div>
                      <div className="font-semibold text-[#16261e]">{ev.event_type}</div>
                      <div className="text-[11px] text-[#6b7d73]">
                        {ev.actor_email || "Unknown actor"}
                        {ev.actor_role ? ` · ${formatRoleLabel(ev.actor_role)}` : ""}
                      </div>
                    </div>
                  </div>
                  <span className="tabular-nums text-[11px] text-[#829089]">
                    {formatDateTime(ev.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
