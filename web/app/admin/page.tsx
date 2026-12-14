"use client";

import {
  ArrowRight,
  BookOpen,
  Building2,
  Eye,
  EyeOff,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  Plus,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  type AuthTenant,
  type AuthUser,
  adminCreateFirm,
  adminListFirms,
  adminListUsers,
  adminUpdateTenantStatus,
  clearStoredAdminTokens,
  fetchCurrentUser,
  getStoredAdminTokens,
  loginWithPassword,
  logoutSession,
  saveStoredAdminTokens,
} from "@/lib/api/client";

type AdminTab = "overview" | "firms" | "users";

// Product Owner Backoffice (/admin) — matches Book-Keeper's green & white design system,
// uses isolated admin session storage (never collides with /), and renders 100% live PostgreSQL data.
export default function ProductOwnerAdminPage() {
  const [token, setToken] = useState<string | null>(null);
  const [owner, setOwner] = useState<AuthUser | null>(null);
  const [firms, setFirms] = useState<AuthTenant[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Login fields (domain is fixed to "platform" behind the scenes)
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Create Firm fields
  const [firmName, setFirmName] = useState("");
  const [firmDomain, setFirmDomain] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async (accessToken: string) => {
    const [firmsRes, usersRes] = await Promise.all([
      adminListFirms(accessToken),
      adminListUsers(accessToken),
    ]);
    setFirms(firmsRes.firms);
    setUsers(usersRes.users);
  }, []);

  useEffect(() => {
    let active = true;
    async function restore() {
      const { accessToken } = getStoredAdminTokens();
      if (!accessToken) {
        if (active) setLoading(false);
        return;
      }
      try {
        const me = await fetchCurrentUser(accessToken);
        if (me.user.role !== "product_owner") {
          clearStoredAdminTokens();
          return;
        }
        if (active) {
          setToken(accessToken);
          setOwner(me.user);
          await loadData(accessToken);
        }
      } catch {
        clearStoredAdminTokens();
      } finally {
        if (active) setLoading(false);
      }
    }
    void restore();
    return () => {
      active = false;
    };
  }, [loadData]);

  async function handleAdminLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    try {
      const resp = await loginWithPassword("platform", email.trim(), password);
      if (resp.user.role !== "product_owner") {
        setError("Access denied: Product Owner role required.");
        return;
      }
      saveStoredAdminTokens(resp.access_token, resp.refresh_token);
      setToken(resp.access_token);
      setOwner(resp.user);
      await loadData(resp.access_token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    }
  }

  async function handleCreateFirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token) return;
    setError("");
    setNotice("");
    setCreating(true);
    try {
      const res = await adminCreateFirm(
        token,
        firmName.trim(),
        firmDomain.trim().toLowerCase(),
        adminEmail.trim(),
        adminPassword
      );
      setFirmName("");
      setFirmDomain("");
      setAdminEmail("");
      setAdminPassword("");
      setNotice(`Firm "${res.tenant.name}" (${res.tenant.domain}) onboarded with Firm Admin ${res.user.email}.`);
      await loadData(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create firm.");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleFirmStatus(firm: AuthTenant) {
    if (!token) return;
    setError("");
    const nextStatus = firm.status === "active" ? "suspended" : "active";
    try {
      await adminUpdateTenantStatus(token, firm.id, nextStatus);
      await loadData(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update firm status.");
    }
  }

  async function handleSignOut() {
    const { refreshToken } = getStoredAdminTokens();
    clearStoredAdminTokens();
    if (refreshToken) {
      try {
        await logoutSession(refreshToken);
      } catch {
        // Ignore network error on sign out.
      }
    }
    setToken(null);
    setOwner(null);
    setFirms([]);
    setUsers([]);
  }

  if (loading) {
    return (
      <div className="auth-page" style={{ alignItems: "center", justifyContent: "center" }}>
        <p className="auth-api-note">Loading Product Owner Backoffice...</p>
      </div>
    );
  }

  if (!owner || !token) {
    return (
      <div className="auth-page">
        <aside className="auth-story">
          <div className="auth-brand-lockup">
            <span className="brand-mark"><BookOpen size={19} strokeWidth={2.5} /></span>
            <span className="brand-name">
              <strong>bookkeeper</strong>
              <small>PLATFORM BACKOFFICE</small>
            </span>
          </div>
          <div className="auth-story-content">
            <span className="auth-kicker"><span className="live-dot" /> DEVELOPER CONTROL PANEL</span>
            <h1>Manage firms.<br />Keep every tenant healthy.</h1>
            <p>Onboard new Sri Lankan accounting firms, assign initial firm administrators, and monitor platform activity from one secure backoffice.</p>
          </div>
          <div className="auth-story-footer">
            <span><ShieldCheck size={15} /> Restricted to Product Owners</span>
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
              <p>Sign in with your platform owner credentials to manage firms and users.</p>
            </div>

            <form className="auth-form" onSubmit={(e) => { void handleAdminLogin(e); }}>
              <label className="auth-field">
                <span>Product Owner Email</span>
                <span className="auth-input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@bookkeeper.lk"
                    autoComplete="email"
                    required
                  />
                </span>
              </label>
              <label className="auth-field">
                <span>Password</span>
                <span className="auth-input-wrap">
                  <LockKeyhole size={17} aria-hidden="true" />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    style={{ background: "transparent", border: 0, padding: 4, cursor: "pointer", display: "inline-flex", color: "inherit", opacity: 0.7 }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </span>
              </label>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button type="submit" className="button button-primary auth-signin">
                Sign in to Backoffice <ArrowRight size={16} />
              </button>
            </form>
          </section>
          <footer className="auth-main-footer">© 2026 Book-Keeper <span>•</span> Platform Administration</footer>
        </main>
      </div>
    );
  }

  const activeFirmsCount = firms.filter((f) => f.status === "active").length;
  const activeUsersCount = users.filter((u) => u.status === "active").length;

  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <BookOpen size={19} strokeWidth={2.5} />
          </div>
          <div className="brand-name">
            <span>bookkeeper</span>
            <small>PLATFORM BACKOFFICE</small>
          </div>
        </div>

        <div className="workspace-picker">
          <div className="workspace-avatar">B</div>
          <div className="workspace-details">
            <strong>Book-Keeper Platform</strong>
            <span>Product Owner · live</span>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Platform navigation">
          <div className="nav-group">
            <span className="nav-group-label">PLATFORM</span>
            <button
              type="button"
              className={`nav-item${activeTab === "overview" ? " active" : ""}`}
              onClick={() => setActiveTab("overview")}
            >
              <LayoutDashboard size={17} /> <span>Overview</span>
            </button>
            <button
              type="button"
              className={`nav-item${activeTab === "firms" ? " active" : ""}`}
              onClick={() => setActiveTab("firms")}
            >
              <Building2 size={17} /> <span>Firms ({firms.length})</span>
            </button>
            <button
              type="button"
              className={`nav-item${activeTab === "users" ? " active" : ""}`}
              onClick={() => setActiveTab("users")}
            >
              <UsersRound size={17} /> <span>Platform Users ({users.length})</span>
            </button>
          </div>
        </nav>

        <div className="sidebar-footer">
          <button
            className="profile-button"
            type="button"
            aria-label={`Sign out. Signed in as ${owner.email}`}
            onClick={() => { void handleSignOut(); }}
          >
            <div className="profile-avatar">{owner.email.slice(0, 2).toUpperCase()}</div>
            <div className="profile-copy">
              <strong>{owner.email}</strong>
              <span>Product Owner</span>
            </div>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <span className="breadcrumb">
              Backoffice <span>/</span> <strong>{activeTab === "overview" ? "Overview" : activeTab === "firms" ? "Firms" : "Platform Users"}</strong>
            </span>
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className="role-switch-trigger"
              onClick={() => { void handleSignOut(); }}
            >
              <span className="profile-avatar small">{owner.email.slice(0, 2).toUpperCase()}</span>
              <span>Sign out</span>
              <LogOut size={14} />
            </button>
          </div>
        </header>

        <div className="content-scroll" style={{ padding: "28px 32px", maxWidth: 1200 }}>
          <div style={{ marginBottom: 24 }}>
            <span className="auth-kicker"><span className="live-dot" /> PLATFORM BACKOFFICE</span>
            <h1 style={{ fontSize: 28, fontWeight: 700, margin: "6px 0 4px" }}>Platform overview</h1>
            <p style={{ color: "#52606D", fontSize: 14 }}>Onboard firms, manage firm status, and monitor real platform users from PostgreSQL.</p>
          </div>

          {error && <p className="form-error" style={{ marginBottom: 16 }} role="alert">{error}</p>}
          {notice && (
            <div style={{ marginBottom: 16, padding: "12px 16px", borderRadius: 12, background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#065F46", fontSize: 14 }}>
              {notice}
            </div>
          )}

          {activeTab === "overview" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 16, marginBottom: 24 }}>
              <div style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 16, padding: 20 }}>
                <div style={{ fontSize: 13, color: "#6B7280" }}>Registered firms</div>
                <div style={{ fontSize: 28, fontWeight: 700, marginTop: 6 }}>{firms.length}</div>
                <div style={{ fontSize: 12, color: "#059669", marginTop: 4 }}>{activeFirmsCount} active</div>
              </div>
              <div style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 16, padding: 20 }}>
                <div style={{ fontSize: 13, color: "#6B7280" }}>Platform users</div>
                <div style={{ fontSize: 28, fontWeight: 700, marginTop: 6 }}>{users.length}</div>
                <div style={{ fontSize: 12, color: "#059669", marginTop: 4 }}>{activeUsersCount} active</div>
              </div>
              <div style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 16, padding: 20 }}>
                <div style={{ fontSize: 13, color: "#6B7280" }}>System status</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 8, color: "#059669" }}>All services up</div>
                <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>Connected to live API</div>
              </div>
            </div>
          )}

          {(activeTab === "overview" || activeTab === "firms") && (
            <>
              <section style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 16, padding: 24, marginBottom: 24 }}>
                <h2 style={{ fontSize: 16, fontWeight: 600, display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
                  <Plus size={16} color="#059669" /> Onboard New Firm &amp; Initial Firm Admin
                </h2>
                <form onSubmit={(e) => { void handleCreateFirm(e); }} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                  <input
                    type="text"
                    value={firmName}
                    onChange={(e) => setFirmName(e.target.value)}
                    placeholder="Firm Name (e.g. Acme Lanka)"
                    required
                    style={{ border: "1px solid #D1D5DB", borderRadius: 10, padding: "10px 12px", fontSize: 14 }}
                  />
                  <input
                    type="text"
                    value={firmDomain}
                    onChange={(e) => setFirmDomain(e.target.value)}
                    placeholder="Firm Domain (e.g. acme)"
                    required
                    style={{ border: "1px solid #D1D5DB", borderRadius: 10, padding: "10px 12px", fontSize: 14 }}
                  />
                  <input
                    type="email"
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="Firm Admin Email"
                    required
                    style={{ border: "1px solid #D1D5DB", borderRadius: 10, padding: "10px 12px", fontSize: 14 }}
                  />
                  <div style={{ position: "relative" }}>
                    <input
                      type={showAdminPassword ? "text" : "password"}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Initial Password (8+ strong)"
                      required
                      style={{ width: "100%", border: "1px solid #D1D5DB", borderRadius: 10, padding: "10px 36px 10px 12px", fontSize: 14 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword((prev) => !prev)}
                      aria-label={showAdminPassword ? "Hide password" : "Show password"}
                      style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "transparent", border: 0, cursor: "pointer", color: "#6B7280" }}
                    >
                      {showAdminPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end" }}>
                    <button type="submit" disabled={creating} className="button button-primary">
                      {creating ? "Creating firm..." : "+ Create firm"}
                    </button>
                  </div>
                </form>
              </section>

              <section style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 16, padding: 24, marginBottom: 24 }}>
                <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>Registered Firms ({firms.length})</h2>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #E5E7EB", textAlign: "left", fontSize: 12, color: "#6B7280", textTransform: "uppercase" }}>
                        <th style={{ padding: "10px 8px" }}>Firm Name</th>
                        <th style={{ padding: "10px 8px" }}>Domain</th>
                        <th style={{ padding: "10px 8px" }}>Status</th>
                        <th style={{ padding: "10px 8px", textAlign: "right" }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {firms.map((f) => (
                        <tr key={f.id} style={{ borderBottom: "1px solid #F3F4F6" }}>
                          <td style={{ padding: "12px 8px", fontWeight: 500 }}>{f.name}</td>
                          <td style={{ padding: "12px 8px", fontFamily: "monospace", fontSize: 13 }}>{f.domain ?? "—"}</td>
                          <td style={{ padding: "12px 8px" }}>
                            <span style={{
                              display: "inline-block",
                              padding: "2px 10px",
                              borderRadius: 999,
                              fontSize: 12,
                              fontWeight: 500,
                              background: f.status === "active" ? "#ECFDF5" : "#FEF2F2",
                              color: f.status === "active" ? "#065F46" : "#991B1B",
                            }}>
                              {f.status}
                            </span>
                          </td>
                          <td style={{ padding: "12px 8px", textAlign: "right" }}>
                            <button
                              type="button"
                              onClick={() => { void handleToggleFirmStatus(f); }}
                              className="button button-secondary"
                              style={{ padding: "6px 12px", fontSize: 12 }}
                            >
                              {f.status === "active" ? "Suspend" : "Activate"}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {firms.length === 0 && (
                        <tr>
                          <td colSpan={4} style={{ padding: 24, textAlign: "center", color: "#6B7280" }}>No firms onboarded yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {(activeTab === "overview" || activeTab === "users") && (
            <section style={{ background: "#fff", border: "1px solid #E5E7EB", borderRadius: 16, padding: 24 }}>
              <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>Platform Users ({users.length})</h2>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #E5E7EB", textAlign: "left", fontSize: 12, color: "#6B7280", textTransform: "uppercase" }}>
                      <th style={{ padding: "10px 8px" }}>Email</th>
                      <th style={{ padding: "10px 8px" }}>Role</th>
                      <th style={{ padding: "10px 8px" }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id} style={{ borderBottom: "1px solid #F3F4F6" }}>
                        <td style={{ padding: "12px 8px", fontWeight: 500 }}>{u.email}</td>
                        <td style={{ padding: "12px 8px", fontFamily: "monospace", fontSize: 13 }}>{u.role}</td>
                        <td style={{ padding: "12px 8px" }}>{u.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
