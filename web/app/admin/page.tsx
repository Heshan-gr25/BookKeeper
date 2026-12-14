"use client";

import { Building2, Eye, EyeOff, LogOut, Plus, ShieldCheck, UsersRound } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  type AuthTenant,
  type AuthUser,
  adminCreateFirm,
  adminListFirms,
  adminListUsers,
  adminUpdateTenantStatus,
  clearStoredTokens,
  fetchCurrentUser,
  getStoredTokens,
  loginWithPassword,
  logoutSession,
  saveStoredTokens,
} from "@/lib/api/client";

// Product Owner Backoffice (/admin) — internal control panel for the developer company
// to onboard Firms, manage firm status, and monitor platform users.
export default function ProductOwnerAdminPage() {
  const [token, setToken] = useState<string | null>(null);
  const [owner, setOwner] = useState<AuthUser | null>(null);
  const [firms, setFirms] = useState<AuthTenant[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Login fields (domain is fixed to "platform" for Product Owner backoffice)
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
      const { accessToken } = getStoredTokens();
      if (!accessToken) {
        if (active) setLoading(false);
        return;
      }
      try {
        const me = await fetchCurrentUser(accessToken);
        if (me.user.role !== "product_owner") {
          if (active) setError("This control panel is restricted to Product Owner accounts.");
          return;
        }
        if (active) {
          setToken(accessToken);
          setOwner(me.user);
          await loadData(accessToken);
        }
      } catch {
        clearStoredTokens();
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
      saveStoredTokens(resp.access_token, resp.refresh_token);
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
    const { refreshToken } = getStoredTokens();
    clearStoredTokens();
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
      <main className="min-h-screen bg-[#090A0F] text-white/80 flex items-center justify-center p-6">
        <p className="text-sm">Loading Product Owner Backoffice...</p>
      </main>
    );
  }

  if (!owner || !token) {
    return (
      <main className="min-h-screen bg-[#090A0F] text-white flex items-center justify-center p-6">
        <section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#16181F] p-8 shadow-2xl">
          <div className="flex items-center gap-3 mb-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <ShieldCheck size={20} />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Book-Keeper Backoffice</p>
              <h1 className="text-xl font-semibold text-white">Product Owner Sign In</h1>
            </div>
          </div>

          <form onSubmit={(e) => { void handleAdminLogin(e); }} className="space-y-4">
            <label className="block">
              <span className="text-xs font-medium text-white/70">Product Owner Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@bookkeeper.lk"
                required
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#0D0E12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-white/70">Password</span>
              <div className="relative mt-1.5">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-white/10 bg-[#0D0E12] px-3.5 py-2.5 pr-10 text-sm text-white outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-white/55 hover:text-white"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 transition"
            >
              Sign in to Backoffice
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#090A0F] text-white px-6 py-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <ShieldCheck size={20} />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Developer Control Panel</p>
              <h1 className="text-2xl font-semibold text-white">Book-Keeper Product Owner Backoffice</h1>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-xs text-white/60">{owner.email}</span>
            <button
              type="button"
              onClick={() => { void handleSignOut(); }}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#16181F] px-3.5 py-2 text-xs font-medium text-white/85 hover:border-white/25"
            >
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </header>

        {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{notice}</div>}

        <section className="rounded-2xl border border-white/[0.08] bg-[#16181F] p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white mb-4">
            <Plus size={16} className="text-emerald-400" /> Onboard New Firm &amp; Initial Firm Admin
          </h2>
          <form onSubmit={(e) => { void handleCreateFirm(e); }} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              value={firmName}
              onChange={(e) => setFirmName(e.target.value)}
              placeholder="Firm Name (e.g. Acme Lanka)"
              required
              className="rounded-lg border border-white/10 bg-[#0D0E12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              value={firmDomain}
              onChange={(e) => setFirmDomain(e.target.value)}
              placeholder="Firm Domain (e.g. acme)"
              required
              className="rounded-lg border border-white/10 bg-[#0D0E12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
            />
            <input
              type="email"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              placeholder="Firm Admin Email"
              required
              className="rounded-lg border border-white/10 bg-[#0D0E12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
            />
            <div className="relative">
              <input
                type={showAdminPassword ? "text" : "password"}
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Initial Password (8+ strong)"
                required
                className="w-full rounded-lg border border-white/10 bg-[#0D0E12] px-3.5 py-2.5 pr-10 text-sm text-white outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowAdminPassword((prev) => !prev)}
                aria-label={showAdminPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-white/55 hover:text-white"
              >
                {showAdminPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={creating}
                className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {creating ? "Creating firm..." : "Create Firm"}
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-[#16181F] p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white mb-4">
            <Building2 size={16} className="text-emerald-400" /> Registered Firms ({firms.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs uppercase text-white/50">
                <tr>
                  <th className="py-2.5 pr-4">Firm Name</th>
                  <th className="py-2.5 pr-4">Domain</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {firms.map((f) => (
                  <tr key={f.id}>
                    <td className="py-3 pr-4 font-medium text-white">{f.name}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-white/75">{f.domain ?? "—"}</td>
                    <td className="py-3 pr-4">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${f.status === "active" ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                        {f.status}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => { void handleToggleFirmStatus(f); }}
                        className="rounded-md border border-white/10 bg-[#0D0E12] px-3 py-1.5 text-xs font-medium text-white/85 hover:border-white/25"
                      >
                        {f.status === "active" ? "Suspend" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
                {firms.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-xs text-white/50">No firms onboarded yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-[#16181F] p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white mb-4">
            <UsersRound size={16} className="text-emerald-400" /> Platform Users ({users.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs uppercase text-white/50">
                <tr>
                  <th className="py-2.5 pr-4">Email</th>
                  <th className="py-2.5 pr-4">Role</th>
                  <th className="py-2.5 pr-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4 text-white">{u.email}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-white/75">{u.role}</td>
                    <td className="py-3 pr-4 text-xs text-white/75">{u.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
