"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowRight,
  Bell,
  BookOpen,
  Building2,
  CreditCard,
  Eye,
  EyeOff,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Menu,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import {
  adminCreateFirm,
  adminListAuditLogs,
  adminListExpiringSubscriptions,
  adminListFirms,
  adminListUsers,
  adminUpdateTenantStatus,
  adminUpdateUserStatus,
  clearStoredAdminTokens,
  fetchCurrentUser,
  fetchHealth,
  getStoredAdminTokens,
  loginWithPassword,
  logoutSession,
  refreshAuthTokens,
  saveStoredAdminTokens,
  type AuditLogItem,
  type AuthTenant,
  type AuthUser,
  type HealthResponse,
  type SubscriptionItem,
} from "../../lib/api/client";
import { AdminAuditPanel } from "../../components/admin/admin-audit-panel";
import { AdminSecurityPanel } from "../../components/admin/admin-security-panel";
import { AdminSubscriptionsPanel } from "../../components/admin/admin-subscriptions-panel";
import {
  adminCardStyle,
  adminInputStyle,
  adminTableHeaderStyle,
  formatDateTime,
  formatRoleLabel,
  getStatusPillStyle,
  type AdminTab,
} from "../../components/admin/admin-types";

const PLATFORM_DOMAIN = "platform";

const TAB_META: Record<AdminTab, { breadcrumb: string; title: string; subtitle: string }> = {
  overview: {
    breadcrumb: "Overview",
    title: "Platform overview",
    subtitle: "Monitor registered firms, platform users, subscription health, and live security events.",
  },
  firms: {
    breadcrumb: "Firms",
    title: "Registered firms",
    subtitle: "Onboard new Sri Lankan accounting firms, assign initial firm administrators, and control tenant access.",
  },
  users: {
    breadcrumb: "System users",
    title: "Platform users",
    subtitle: "Inspect user accounts across all firms and manage account activation states.",
  },
  subscriptions: {
    breadcrumb: "Subscriptions",
    title: "Subscriptions & billing",
    subtitle: "Assign LKR subscription plans, verify manual bank transfers, and track renewals.",
  },
  audit: {
    breadcrumb: "Audit log",
    title: "Audit log",
    subtitle: "Review the immutable PostgreSQL compliance trail and export filtered records to CSV.",
  },
  security: {
    breadcrumb: "Security",
    title: "Account & platform security",
    subtitle: "Inspect your active Product Owner session, API telemetry, and rotate your password.",
  },
};

function initialsFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "PO";
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return local.slice(0, 2).toUpperCase();
}

export default function ProductOwnerAdminPage() {
  const [checking, setChecking] = useState(true);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenant, setTenant] = useState<AuthTenant | null>(null);

  // Navigation & layout
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setNotificationsOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Login form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [authError, setAuthError] = useState("");
  const [submittingLogin, setSubmittingLogin] = useState(false);

  // Core backoffice data
  const [firms, setFirms] = useState<AuthTenant[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [recentAudit, setRecentAudit] = useState<AuditLogItem[]>([]);
  const [expiringSubs, setExpiringSubs] = useState<SubscriptionItem[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  // Firms view controls
  const [showOnboardForm, setShowOnboardForm] = useState(false);
  const [firmSearch, setFirmSearch] = useState("");
  const [firmStatusFilter, setFirmStatusFilter] = useState("all");
  const [companyName, setCompanyName] = useState("");
  const [firmDomain, setFirmDomain] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [creatingFirm, setCreatingFirm] = useState(false);

  // Users view controls
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [userStatusFilter, setUserStatusFilter] = useState("all");

  // Toast feedback
  const [toast, setToast] = useState<{ message: string; isError: boolean } | null>(null);

  const notify = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadBackofficeData = useCallback(async (token: string) => {
    setLoadingData(true);
    try {
      const [firmsRes, usersRes, auditRes, expiringRes, healthRes] = await Promise.all([
        adminListFirms(token),
        adminListUsers(token),
        adminListAuditLogs(token, { limit: 6 }).catch(() => ({ audit_logs: [] })),
        adminListExpiringSubscriptions(token, 30).catch(() => ({ subscriptions: [] })),
        fetchHealth().catch(() => null),
      ]);
      setFirms(firmsRes.firms ?? []);
      setUsers(usersRes.users ?? []);
      setRecentAudit(auditRes.audit_logs ?? []);
      setExpiringSubs(expiringRes.subscriptions ?? []);
      setHealth(healthRes);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load backoffice data.", true);
    } finally {
      setLoadingData(false);
    }
  }, [notify]);

  useEffect(() => {
    let active = true;
    async function restore() {
      const { accessToken: storedAccess, refreshToken: storedRefresh } = getStoredAdminTokens();
      if (!storedAccess && !storedRefresh) {
        if (active) setChecking(false);
        return;
      }
      try {
        if (storedAccess) {
          const me = await fetchCurrentUser(storedAccess);
          if (me.user.role === "product_owner") {
            if (active) {
              setAccessToken(storedAccess);
              setUser(me.user);
              setTenant(me.tenant);
            }
            await loadBackofficeData(storedAccess);
            return;
          }
        }
      } catch {
        // Access token expired; fall through to refresh.
      }
      if (storedRefresh) {
        try {
          const refreshed = await refreshAuthTokens(storedRefresh);
          if (refreshed.user.role === "product_owner") {
            saveStoredAdminTokens(refreshed.access_token, refreshed.refresh_token);
            if (active) {
              setAccessToken(refreshed.access_token);
              setUser(refreshed.user);
              setTenant(refreshed.tenant);
            }
            await loadBackofficeData(refreshed.access_token);
            return;
          }
        } catch {
          clearStoredAdminTokens();
        }
      }
      clearStoredAdminTokens();
    }
    void restore().finally(() => {
      if (active) setChecking(false);
    });
    return () => {
      active = false;
    };
  }, [loadBackofficeData]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    if (!email.trim() || !password) {
      setAuthError("Enter your Product Owner email and password.");
      return;
    }
    setSubmittingLogin(true);
    try {
      const resp = await loginWithPassword(PLATFORM_DOMAIN, email.trim(), password);
      if (resp.user.role !== "product_owner") {
        setAuthError("Access denied. Only Product Owner accounts can sign in to the backoffice.");
        return;
      }
      saveStoredAdminTokens(resp.access_token, resp.refresh_token);
      setAccessToken(resp.access_token);
      setUser(resp.user);
      setTenant(resp.tenant);
      await loadBackofficeData(resp.access_token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setSubmittingLogin(false);
    }
  }

  async function handleSignOut() {
    const { refreshToken } = getStoredAdminTokens();
    clearStoredAdminTokens();
    if (refreshToken) {
      try {
        await logoutSession(refreshToken);
      } catch {
        // Local admin tokens already cleared.
      }
    }
    setAccessToken(null);
    setUser(null);
    setTenant(null);
    setFirms([]);
    setUsers([]);
    setRecentAudit([]);
    setExpiringSubs([]);
  }

  async function handleCreateFirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken) return;
    if (!companyName.trim() || !firmDomain.trim() || !adminEmail.trim() || adminPassword.length < 8) {
      notify("Fill in Firm Name, Domain, Admin Email, and an 8+ character password.", true);
      return;
    }
    setCreatingFirm(true);
    try {
      const res = await adminCreateFirm(
        accessToken,
        companyName.trim(),
        firmDomain.trim().toLowerCase(),
        adminEmail.trim(),
        adminPassword
      );
      notify(`Onboarded "${res.tenant.name}" (${res.tenant.domain}) with Firm Admin ${res.user.email}.`);
      setCompanyName("");
      setFirmDomain("");
      setAdminEmail("");
      setAdminPassword("");
      setShowOnboardForm(false);
      await loadBackofficeData(accessToken);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not onboard firm.", true);
    } finally {
      setCreatingFirm(false);
    }
  }

  async function handleToggleFirmStatus(firm: AuthTenant) {
    if (!accessToken) return;
    const nextStatus = firm.status === "active" ? "suspended" : "active";
    try {
      await adminUpdateTenantStatus(accessToken, firm.id, nextStatus);
      notify(`Firm "${firm.name}" marked ${nextStatus}.`);
      await loadBackofficeData(accessToken);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update firm status.", true);
    }
  }

  async function handleToggleUserStatus(target: AuthUser) {
    if (!accessToken) return;
    const nextStatus = target.status === "active" ? "inactive" : "active";
    try {
      await adminUpdateUserStatus(accessToken, target.id, nextStatus);
      notify(`User ${target.email} marked ${nextStatus}.`);
      await loadBackofficeData(accessToken);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update user status.", true);
    }
  }

  const firmMap = useMemo(() => new Map(firms.map((f) => [f.id, f])), [firms]);

  const filteredFirms = useMemo(() => {
    const q = firmSearch.trim().toLowerCase();
    return firms.filter((f) => {
      const matchesQuery =
        !q || f.name.toLowerCase().includes(q) || (f.domain ?? "").toLowerCase().includes(q);
      const matchesStatus = firmStatusFilter === "all" || f.status === firmStatusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [firms, firmSearch, firmStatusFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      const firmName = firmMap.get(u.tenant_id)?.name.toLowerCase() ?? "";
      const matchesQuery = !q || u.email.toLowerCase().includes(q) || firmName.includes(q);
      const matchesRole = userRoleFilter === "all" || u.role === userRoleFilter;
      const matchesStatus = userStatusFilter === "all" || u.status === userStatusFilter;
      return matchesQuery && matchesRole && matchesStatus;
    });
  }, [users, firmMap, userSearch, userRoleFilter, userStatusFilter]);

  const globalSearchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ key: string; title: string; subtitle: string; section: string; onSelect: () => void }> = [];
    for (const f of firms) {
      if (f.name.toLowerCase().includes(q) || (f.domain ?? "").toLowerCase().includes(q)) {
        results.push({
          key: `firm-${f.id}`,
          title: f.name,
          subtitle: `${f.domain ?? ""} · ${f.status}`,
          section: "Firms",
          onSelect: () => {
            setFirmSearch(f.name);
            setActiveTab("firms");
          },
        });
      }
    }
    for (const u of users) {
      if (u.email.toLowerCase().includes(q) || u.role.toLowerCase().includes(q)) {
        results.push({
          key: `user-${u.id}`,
          title: u.email,
          subtitle: `${formatRoleLabel(u.role)} · ${u.status}`,
          section: "System users",
          onSelect: () => {
            setUserSearch(u.email);
            setActiveTab("users");
          },
        });
      }
    }
    for (const evt of recentAudit) {
      if (evt.event_type.toLowerCase().includes(q) || (evt.actor_email ?? "").toLowerCase().includes(q)) {
        results.push({
          key: `audit-${evt.id}`,
          title: evt.event_type,
          subtitle: `${evt.actor_email || "system"} · ${evt.status}`,
          section: "Audit log",
          onSelect: () => {
            setActiveTab("audit");
          },
        });
      }
    }
    return results.slice(0, 8);
  }, [globalSearch, firms, users, recentAudit]);

  if (checking) {
    return (
      <div className="auth-page" style={{ alignItems: "center", justifyContent: "center" }}>
        <p className="auth-api-note">Verifying Product Owner session...</p>
      </div>
    );
  }

  // Product Owner Sign-In Screen
  if (!user || !accessToken) {
    return (
      <div className="auth-page">
        <aside className="auth-story">
          <div className="auth-brand-lockup">
            <span className="brand-mark" aria-hidden="true">
              <BookOpen size={19} strokeWidth={2.5} />
            </span>
            <span className="brand-name">
              <strong>bookkeeper</strong>
              <small>PLATFORM BACKOFFICE</small>
            </span>
          </div>

          <div className="auth-story-content">
            <span className="auth-kicker">
              <span className="live-dot" /> DEVELOPER CONTROL PANEL
            </span>
            <h1>
              Manage firms.
              <br />
              Keep every tenant healthy.
            </h1>
            <p>
              Onboard new Sri Lankan accounting firms, assign initial firm administrators, manage LKR subscriptions, and monitor audit compliance from one secure backoffice.
            </p>
          </div>

          <div className="auth-story-footer">
            <span>
              <ShieldCheck size={15} /> Restricted to Product Owners
            </span>
            <span>Isolated admin session</span>
          </div>
          <div className="auth-orbit auth-orbit-one" />
          <div className="auth-orbit auth-orbit-two" />
        </aside>

        <main className="auth-main">
          <section className="auth-card" aria-labelledby="admin-login-title">
            <div className="auth-heading">
              <span className="auth-kicker">BOOK-KEEPER BACKOFFICE</span>
              <h2 id="admin-login-title">Product Owner Sign In</h2>
              <p>Sign in with your platform owner credentials to manage firms, subscriptions, and users.</p>
            </div>

            <form className="auth-form" onSubmit={(e) => { void handleLogin(e); }} noValidate>
              <label className="auth-field">
                <span>Product Owner Email</span>
                <span className="auth-input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input
                    id="admin-email"
                    type="email"
                    placeholder="owner@bookkeeper.lk"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="username"
                    required
                  />
                </span>
              </label>

              <label className="auth-field">
                <span>Password</span>
                <span className="auth-input-wrap">
                  <Lock size={17} aria-hidden="true" />
                  <input
                    id="admin-password"
                    type={showLoginPassword ? "text" : "password"}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showLoginPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    style={{
                      background: "transparent",
                      border: 0,
                      padding: 4,
                      cursor: "pointer",
                      color: "inherit",
                      opacity: 0.7,
                      display: "inline-flex",
                      alignItems: "center",
                    }}
                  >
                    {showLoginPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </span>
              </label>

              {authError && <p className="form-error" role="alert">{authError}</p>}

              <button type="submit" className="button button-primary auth-signin" disabled={submittingLogin}>
                {submittingLogin ? "Signing in..." : "Sign in to Backoffice"} <ArrowRight size={16} />
              </button>
            </form>
          </section>
          <p className="auth-api-note">© 2026 Book-Keeper · Platform Administration</p>
        </main>
      </div>
    );
  }

  const activeFirmsCount = firms.filter((f) => f.status === "active").length;
  const activeUsersCount = users.filter((u) => u.status === "active").length;
  const meta = TAB_META[activeTab];

  function selectTab(tab: AdminTab) {
    setActiveTab(tab);
    setMobileNavOpen(false);
  }

  return (
    <div className={`workspace${mobileNavOpen ? " workspace-nav-open" : ""}`}>
      {mobileNavOpen && (
        <button
          className="mobile-backdrop"
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Sidebar — exact Book-Keeper classes from globals.css */}
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <BookOpen size={19} strokeWidth={2.5} />
          </div>
          <div className="brand-name">
            <span>bookkeeper</span>
            <small>PLATFORM BACKOFFICE</small>
          </div>
          <button
            type="button"
            className="icon-button sidebar-close"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="workspace-picker">
          <div className="workspace-avatar">B</div>
          <div className="workspace-details">
            <strong>{tenant?.name ?? "Book-Keeper Platform"}</strong>
            <span>Product Owner · Live API</span>
          </div>
        </div>

        <nav className="main-navigation" aria-label="Backoffice navigation">
          <div className="nav-section">
            <p className="nav-section-title">PLATFORM</p>
            <button
              type="button"
              className={`nav-link${activeTab === "overview" ? " active" : ""}`}
              onClick={() => selectTab("overview")}
              aria-current={activeTab === "overview" ? "page" : undefined}
            >
              <LayoutDashboard size={18} strokeWidth={1.8} />
              <span>Overview</span>
            </button>
            <button
              type="button"
              className={`nav-link${activeTab === "firms" ? " active" : ""}`}
              onClick={() => selectTab("firms")}
              aria-current={activeTab === "firms" ? "page" : undefined}
            >
              <Building2 size={18} strokeWidth={1.8} />
              <span>Firms</span>
              <span className="nav-count">{firms.length}</span>
            </button>
            <button
              type="button"
              className={`nav-link${activeTab === "users" ? " active" : ""}`}
              onClick={() => selectTab("users")}
              aria-current={activeTab === "users" ? "page" : undefined}
            >
              <Users size={18} strokeWidth={1.8} />
              <span>System users</span>
              <span className="nav-count">{users.length}</span>
            </button>
          </div>

          <div className="nav-section">
            <p className="nav-section-title">OPERATIONS</p>
            <button
              type="button"
              className={`nav-link${activeTab === "subscriptions" ? " active" : ""}`}
              onClick={() => selectTab("subscriptions")}
              aria-current={activeTab === "subscriptions" ? "page" : undefined}
            >
              <CreditCard size={18} strokeWidth={1.8} />
              <span>Subscriptions</span>
              {expiringSubs.length > 0 && <span className="nav-count">{expiringSubs.length}</span>}
            </button>
            <button
              type="button"
              className={`nav-link${activeTab === "audit" ? " active" : ""}`}
              onClick={() => selectTab("audit")}
              aria-current={activeTab === "audit" ? "page" : undefined}
            >
              <ScrollText size={18} strokeWidth={1.8} />
              <span>Audit log</span>
            </button>
            <button
              type="button"
              className={`nav-link${activeTab === "security" ? " active" : ""}`}
              onClick={() => selectTab("security")}
              aria-current={activeTab === "security" ? "page" : undefined}
            >
              <ShieldCheck size={18} strokeWidth={1.8} />
              <span>Security</span>
            </button>
          </div>
        </nav>

        <div className="sidebar-bottom">
          <button
            className="profile-button"
            type="button"
            onClick={() => { void handleSignOut(); }}
            title="Sign out of Backoffice"
          >
            <div className="profile-avatar">{initialsFromEmail(user.email)}</div>
            <div className="profile-copy">
              <strong>{user.email}</strong>
              <span>Product Owner</span>
            </div>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div className="breadcrumb">
              <span>Backoffice</span>
              <span className="breadcrumb-divider">/</span>
              <strong>{meta.breadcrumb}</strong>
            </div>
          </div>

          <div className="topbar-actions">
            <div className="global-search-wrap">
              <label className="global-search">
                <Search size={17} />
                <input
                  ref={searchInputRef}
                  type="search"
                  placeholder="Search anything"
                  value={globalSearch}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(event) => {
                    setGlobalSearch(event.target.value);
                    setSearchOpen(true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setGlobalSearch("");
                      setSearchOpen(false);
                    }
                  }}
                  aria-label="Search firms, platform users, and audit events"
                  aria-expanded={searchOpen && Boolean(globalSearch.trim())}
                  aria-controls={searchOpen && globalSearch.trim() ? "admin-search-results" : undefined}
                />
                <kbd>Ctrl K</kbd>
              </label>
              {searchOpen && globalSearch.trim() && (
                <div id="admin-search-results" className="global-search-results" role="listbox" aria-label="Search results">
                  {globalSearchResults.length > 0 ? (
                    globalSearchResults.map((item) => (
                      <button
                        type="button"
                        role="option"
                        key={item.key}
                        onClick={() => {
                          item.onSelect();
                          setGlobalSearch("");
                          setSearchOpen(false);
                        }}
                      >
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.subtitle}</small>
                        </span>
                        <em>{item.section}</em>
                      </button>
                    ))
                  ) : (
                    <p>No matching firms, users, or audit events.</p>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="role-switch-trigger"
              onClick={() => { void handleSignOut(); }}
            >
              <span className="profile-avatar small">{initialsFromEmail(user.email)}</span>
              <span>Sign out</span>
              <LogOut size={14} />
            </button>

            <div className="notification-wrap">
              <button
                type="button"
                className="icon-button notification-button"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((open) => !open)}
              >
                <Bell size={18} />
                {expiringSubs.length > 0 && <span className="notification-dot" />}
              </button>
              {notificationsOpen && (
                <div className="notification-popover">
                  {expiringSubs.length > 0 ? (
                    <>
                      <strong>{expiringSubs.length} subscription alert{expiringSubs.length > 1 ? "s" : ""}</strong>
                      <p>
                        {expiringSubs.length} tenant subscription{expiringSubs.length > 1 ? "s are" : " is"} expiring within 30 days or suspended.
                      </p>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ marginTop: 10, width: "100%" }}
                        onClick={() => {
                          setNotificationsOpen(false);
                          selectTab("subscriptions");
                        }}
                      >
                        Review subscriptions <ArrowRight size={14} />
                      </button>
                    </>
                  ) : (
                    <>
                      <strong>You’re all caught up</strong>
                      <p>All firm subscriptions and platform services are healthy.</p>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="topbar-divider" />
            <div className="topbar-profile">
              <div className="profile-avatar small">{initialsFromEmail(user.email)}</div>
              <div className="profile-copy top-profile-copy">
                <strong>{user.email}</strong>
                <span>Product Owner</span>
              </div>
            </div>
          </div>
        </header>

        <div className="page-content">
          {/* Page Header */}
          <section className="page-heading">
            <div>
              <div className="eyebrow">
                <span className="live-dot" /> PLATFORM BACKOFFICE
              </div>
              <h1>{meta.title}</h1>
              <p>{meta.subtitle}</p>
            </div>

            <div className="heading-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => { void loadBackofficeData(accessToken); }}
                disabled={loadingData}
              >
                <RefreshCw size={15} /> {loadingData ? "Syncing..." : "Refresh"}
              </button>
              {(activeTab === "overview" || activeTab === "firms") && (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => {
                    setActiveTab("firms");
                    setShowOnboardForm(true);
                  }}
                >
                  <Plus size={16} /> Onboard firm
                </button>
              )}
            </div>
          </section>

          {/* Floating Toast Notification */}
          {toast && (
            <div
              role="status"
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                padding: "12px 16px",
                borderRadius: 12,
                marginBottom: 18,
                fontSize: 13.5,
                fontWeight: 500,
                background: toast.isError ? "#fef2f2" : "#eaf7f1",
                border: toast.isError ? "1px solid #fecaca" : "1px solid #ccebd9",
                color: toast.isError ? "#b91c1c" : "#0b6e4f",
              }}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToast(null)}
                style={{ background: "none", border: 0, cursor: "pointer", color: "inherit", display: "inline-flex" }}
              >
                <X size={15} />
              </button>
            </div>
          )}

          {/* ==================== OVERVIEW TAB ==================== */}
          {activeTab === "overview" && (
            <div style={{ display: "grid", gap: 20 }}>
              {/* 4-Column Standardized KPI Row */}
              <div className="metrics-grid management-metrics" aria-label="Platform summary">
                <article className="metric-card">
                  <div className="metric-top">
                    <span className="metric-icon green"><Building2 size={18} strokeWidth={1.9} /></span>
                  </div>
                  <span className="metric-label">Registered firms</span>
                  <strong className="metric-amount">{firms.length}</strong>
                  <div className="metric-change">
                    <span>{activeFirmsCount} active across platform</span>
                  </div>
                </article>

                <article className="metric-card">
                  <div className="metric-top">
                    <span className="metric-icon purple"><Users size={18} strokeWidth={1.9} /></span>
                  </div>
                  <span className="metric-label">Platform users</span>
                  <strong className="metric-amount">{users.length}</strong>
                  <div className="metric-change">
                    <span>{activeUsersCount} active accounts</span>
                  </div>
                </article>

                <article className="metric-card">
                  <div className="metric-top">
                    <span className="metric-icon amber"><CreditCard size={18} strokeWidth={1.9} /></span>
                  </div>
                  <span className="metric-label">Renewals due (30d)</span>
                  <strong className="metric-amount">{expiringSubs.length}</strong>
                  <div className={`metric-change${expiringSubs.length > 0 ? " metric-alert" : ""}`}>
                    <span>{expiringSubs.length > 0 ? "Needs renewal follow-up" : "All billing periods healthy"}</span>
                  </div>
                </article>

                <article className="metric-card">
                  <div className="metric-top">
                    <span className="metric-icon rose"><Activity size={18} strokeWidth={1.9} /></span>
                  </div>
                  <span className="metric-label">System status</span>
                  <strong className="metric-amount" style={{ fontSize: 22 }}>
                    {health?.status === "ok" ? "All services up" : "Check API"}
                  </strong>
                  <div className="metric-change">
                    <span>{health ? `${health.service} · ${health.env}` : "Go API unreachable"}</span>
                  </div>
                </article>
              </div>

              {/* 2-Column Live Summary: Firms + Recent Audit Events */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 20 }}>
                <section style={adminCardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                    <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
                      Firm Directory
                    </h2>
                    <button
                      type="button"
                      onClick={() => selectTab("firms")}
                      style={{ background: "none", border: 0, color: "#07865e", fontSize: 13, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      Manage all <ArrowRight size={14} />
                    </button>
                  </div>

                  {firms.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 13.5, color: "#5c6f64" }}>No firms onboarded yet.</p>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      {firms.slice(0, 6).map((f) => (
                        <div
                          key={f.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "10px 12px",
                            borderRadius: 10,
                            background: "#f8faf9",
                            border: "1px solid #edf2ef",
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 14, color: "#16261e" }}>{f.name}</div>
                            <div style={{ fontSize: 12, fontFamily: "monospace", color: "#5c6f64" }}>{f.domain}</div>
                          </div>
                          <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, ...getStatusPillStyle(f.status) }}>
                            {f.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section style={adminCardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                    <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
                      Recent Audit Activity
                    </h2>
                    <button
                      type="button"
                      onClick={() => selectTab("audit")}
                      style={{ background: "none", border: 0, color: "#07865e", fontSize: 13, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      View full log <ArrowRight size={14} />
                    </button>
                  </div>

                  {recentAudit.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 13.5, color: "#5c6f64" }}>No recent audit events recorded.</p>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      {recentAudit.map((evt) => (
                        <div
                          key={evt.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 10,
                            padding: "10px 12px",
                            borderRadius: 10,
                            background: "#f8faf9",
                            border: "1px solid #edf2ef",
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 600, color: "#16261e" }}>
                              {evt.event_type}
                            </div>
                            <div style={{ fontSize: 12, color: "#5c6f64", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {evt.actor_email || "system"} · {formatDateTime(evt.created_at)}
                            </div>
                          </div>
                          <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 600, flexShrink: 0, ...getStatusPillStyle(evt.status) }}>
                            {evt.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ==================== FIRMS TAB ==================== */}
          {activeTab === "firms" && (
            <div style={{ display: "grid", gap: 20 }}>
              {showOnboardForm && (
                <section style={adminCardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Plus size={18} color="#07865e" />
                      <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
                        Onboard New Firm &amp; Initial Firm Admin
                      </h2>
                    </div>
                    <button
                      type="button"
                      aria-label="Close onboard form"
                      onClick={() => setShowOnboardForm(false)}
                      style={{ background: "none", border: 0, cursor: "pointer", color: "#6b7d73", display: "inline-flex" }}
                    >
                      <X size={17} />
                    </button>
                  </div>

                  <form onSubmit={(e) => { void handleCreateFirm(e); }} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
                    <div style={{ display: "grid", gap: 5 }}>
                      <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Firm Name</label>
                      <div className="auth-input-wrap" style={{ height: 42 }}>
                        <input
                          type="text"
                          placeholder="e.g. Serendib Holdings"
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div style={{ display: "grid", gap: 5 }}>
                      <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Firm Domain</label>
                      <div className="auth-input-wrap" style={{ height: 42 }}>
                        <input
                          type="text"
                          placeholder="e.g. serendib"
                          value={firmDomain}
                          onChange={(e) => setFirmDomain(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div style={{ display: "grid", gap: 5 }}>
                      <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Initial Firm Admin Email</label>
                      <div className="auth-input-wrap" style={{ height: 42 }}>
                        <input
                          type="email"
                          placeholder="admin@firm.lk"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          autoComplete="off"
                          required
                        />
                      </div>
                    </div>

                    <div style={{ display: "grid", gap: 5 }}>
                      <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Initial Password</label>
                      <div className="auth-input-wrap" style={{ height: 42 }}>
                        <input
                          type={showAdminPassword ? "text" : "password"}
                          placeholder="Min 8 characters"
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          autoComplete="new-password"
                          required
                        />
                        <button
                          type="button"
                          aria-label={showAdminPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowAdminPassword((p) => !p)}
                          style={{ background: "none", border: 0, padding: 4, cursor: "pointer", color: "#6b7d73", display: "inline-flex" }}
                        >
                          {showAdminPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>

                    <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
                      <button
                        type="button"
                        onClick={() => setShowOnboardForm(false)}
                        style={{
                          height: 38,
                          padding: "0 14px",
                          borderRadius: 9,
                          border: "1px solid #dce5e0",
                          background: "#fff",
                          color: "#2b3d33",
                          fontSize: 13.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={creatingFirm}
                        style={{
                          height: 38,
                          padding: "0 18px",
                          borderRadius: 9,
                          border: 0,
                          background: "#07865e",
                          color: "#fff",
                          fontSize: 13.5,
                          fontWeight: 600,
                          cursor: creatingFirm ? "not-allowed" : "pointer",
                          opacity: creatingFirm ? 0.7 : 1,
                        }}
                      >
                        {creatingFirm ? "Creating firm..." : "Create firm"}
                      </button>
                    </div>
                  </form>
                </section>
              )}

              <section style={adminCardStyle}>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
                  <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
                    All Registered Firms ({filteredFirms.length})
                  </h2>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                      <Search size={14} color="#6b7d73" style={{ position: "absolute", left: 10, pointerEvents: "none" }} />
                      <input
                        type="text"
                        placeholder="Search firm or domain..."
                        value={firmSearch}
                        onChange={(e) => setFirmSearch(e.target.value)}
                        style={{ ...adminInputStyle, paddingLeft: 32, width: 220 }}
                      />
                    </div>
                    <select
                      aria-label="Filter firms by status"
                      value={firmStatusFilter}
                      onChange={(e) => setFirmStatusFilter(e.target.value)}
                      style={adminInputStyle}
                    >
                      <option value="all">All statuses</option>
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>

                {filteredFirms.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 13.5, color: "#5c6f64" }}>No firms match your filter.</p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                      <thead>
                        <tr style={adminTableHeaderStyle}>
                          <th style={{ padding: "10px" }}>Firm Name</th>
                          <th style={{ padding: "10px" }}>Domain</th>
                          <th style={{ padding: "10px" }}>Status</th>
                          <th style={{ padding: "10px" }}>Tenant ID</th>
                          <th style={{ padding: "10px", textAlign: "right" }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredFirms.map((firm) => (
                          <tr key={firm.id} style={{ borderBottom: "1px solid #f1f5f3", fontSize: 13.5 }}>
                            <td style={{ padding: "12px 10px", fontWeight: 600, color: "#16261e" }}>{firm.name}</td>
                            <td style={{ padding: "12px 10px" }}>
                              <code style={{ fontSize: 12.5, background: "#f2f5f3", padding: "2px 8px", borderRadius: 6, color: "#2b3d33" }}>
                                {firm.domain}
                              </code>
                            </td>
                            <td style={{ padding: "12px 10px" }}>
                              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, ...getStatusPillStyle(firm.status) }}>
                                {firm.status}
                              </span>
                            </td>
                            <td style={{ padding: "12px 10px", fontFamily: "monospace", fontSize: 12, color: "#6b7d73" }}>
                              {firm.id.slice(0, 8)}…
                            </td>
                            <td style={{ padding: "12px 10px", textAlign: "right" }}>
                              <button
                                type="button"
                                onClick={() => { void handleToggleFirmStatus(firm); }}
                                style={{
                                  padding: "6px 12px",
                                  borderRadius: 8,
                                  border: "1px solid #dce5e0",
                                  background: "#fff",
                                  color: firm.status === "active" ? "#b91c1c" : "#07865e",
                                  fontSize: 12.5,
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                {firm.status === "active" ? "Suspend" : "Activate"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ==================== SYSTEM USERS TAB ==================== */}
          {activeTab === "users" && (
            <section style={adminCardStyle}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
                <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
                  Platform Users ({filteredUsers.length})
                </h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                    <Search size={14} color="#6b7d73" style={{ position: "absolute", left: 10, pointerEvents: "none" }} />
                    <input
                      type="text"
                      placeholder="Search email or firm..."
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      style={{ ...adminInputStyle, paddingLeft: 32, width: 220 }}
                    />
                  </div>
                  <select
                    aria-label="Filter users by role"
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value)}
                    style={adminInputStyle}
                  >
                    <option value="all">All roles</option>
                    <option value="product_owner">Product Owner</option>
                    <option value="firm_admin">Firm Admin</option>
                    <option value="branch_admin">Branch Admin</option>
                    <option value="accountant">Accountant</option>
                    <option value="cashier">Cashier</option>
                    <option value="salesperson">Salesperson</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <select
                    aria-label="Filter users by status"
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value)}
                    style={adminInputStyle}
                  >
                    <option value="all">All statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="locked">Locked</option>
                  </select>
                </div>
              </div>

              {filteredUsers.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13.5, color: "#5c6f64" }}>No platform users match your filter.</p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                    <thead>
                      <tr style={adminTableHeaderStyle}>
                        <th style={{ padding: "10px" }}>Email</th>
                        <th style={{ padding: "10px" }}>Tenant / Firm</th>
                        <th style={{ padding: "10px" }}>Role</th>
                        <th style={{ padding: "10px" }}>Status</th>
                        <th style={{ padding: "10px", textAlign: "right" }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.map((u) => {
                        const matchedFirm = firmMap.get(u.tenant_id);
                        const isSelfOrOwner = u.role === "product_owner" || u.id === user.id;
                        return (
                          <tr key={u.id} style={{ borderBottom: "1px solid #f1f5f3", fontSize: 13.5 }}>
                            <td style={{ padding: "12px 10px", fontWeight: 600, color: "#16261e" }}>{u.email}</td>
                            <td style={{ padding: "12px 10px", color: "#5c6f64" }}>
                              {matchedFirm
                                ? `${matchedFirm.name} (${matchedFirm.domain})`
                                : u.role === "product_owner"
                                  ? "Book-Keeper Platform"
                                  : `${u.tenant_id.slice(0, 8)}…`}
                            </td>
                            <td style={{ padding: "12px 10px" }}>
                              <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: 12, fontWeight: 600, background: "#f2f5f3", color: "#2b3d33" }}>
                                {formatRoleLabel(u.role)}
                              </span>
                            </td>
                            <td style={{ padding: "12px 10px" }}>
                              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, ...getStatusPillStyle(u.status) }}>
                                {u.status}
                              </span>
                            </td>
                            <td style={{ padding: "12px 10px", textAlign: "right" }}>
                              {isSelfOrOwner ? (
                                <span style={{ fontSize: 12, color: "#9aa8a0" }}>Protected</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => { void handleToggleUserStatus(u); }}
                                  style={{
                                    padding: "6px 12px",
                                    borderRadius: 8,
                                    border: "1px solid #dce5e0",
                                    background: "#fff",
                                    color: u.status === "active" ? "#b91c1c" : "#07865e",
                                    fontSize: 12.5,
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                >
                                  {u.status === "active" ? "Deactivate" : "Activate"}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* ==================== SUBSCRIPTIONS TAB ==================== */}
          {activeTab === "subscriptions" && (
            <AdminSubscriptionsPanel accessToken={accessToken} firms={firms} onNotify={notify} />
          )}

          {/* ==================== AUDIT LOG TAB ==================== */}
          {activeTab === "audit" && (
            <AdminAuditPanel accessToken={accessToken} onNotify={notify} />
          )}

          {/* ==================== SECURITY TAB ==================== */}
          {activeTab === "security" && (
            <AdminSecurityPanel
              accessToken={accessToken}
              user={user}
              tenant={tenant}
              health={health}
              onNotify={notify}
            />
          )}
        </div>
      </main>
    </div>
  );
}
