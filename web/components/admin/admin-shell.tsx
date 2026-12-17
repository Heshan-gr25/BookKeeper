"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  CreditCard,
  LayoutDashboard,
  Megaphone,
  Menu,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  fetchCurrentUser,
  loginWithPassword,
  logoutSession,
  refreshAuthTokens,
  signOutAfterRevocation,
} from "@/lib/api/auth";
import {
  clearStoredAdminTokens,
  getStoredAdminTokens,
  saveStoredAdminTokens,
} from "@/lib/api/tokens";
import type { AuthTenant, AuthUser } from "@/lib/api/types";
import { adminKeys } from "@/hooks/use-admin-queries";
import { AccountMenu } from "@/components/account-menu";
import { WorkspaceLoadingScreen } from "@/components/ui/workspace-loading-screen";
import { NotificationBell } from "@/components/ui/notification-bell";
import { ForcePasswordChangeModal } from "@/components/auth/force-password-change-modal";
import { Button } from "@/components/ui/primitives";
import { AdminLoginView } from "./admin-login-view";

const PLATFORM_DOMAIN = "platform";

interface AdminSessionContextValue {
  accessToken: string;
  user: AuthUser;
  tenant: AuthTenant;
  notify: (message: string, isError?: boolean) => void;
  signOut: () => Promise<void>;
}

const AdminSessionContext = createContext<AdminSessionContextValue | null>(null);

export function useAdminSession(): AdminSessionContextValue {
  const ctx = useContext(AdminSessionContext);
  if (!ctx) {
    throw new Error("useAdminSession must be used inside AdminShell");
  }
  return ctx;
}

const NAV_ITEMS = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/firms", label: "Firms", icon: Building2 },
  { href: "/admin/users", label: "System users", icon: Users },
  { href: "/admin/subscriptions", label: "Subscriptions", icon: CreditCard },
  { href: "/admin/communications", label: "Announcements", icon: Megaphone },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText },
  { href: "/admin/security", label: "Security", icon: ShieldCheck },
  { href: "/admin/settings", label: "System & settings", icon: Settings },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [checking, setChecking] = useState(true);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenant, setTenant] = useState<AuthTenant | null>(null);
  const [authError, setAuthError] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const desktop = window.matchMedia("(min-width: 64rem)");
    const close = () => setMobileNavOpen(false);
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const trigger = menuButton.current;
    closeButton.current?.focus();
    window.addEventListener("keydown", handleEscape);
    desktop.addEventListener("change", close);
    return () => {
      window.removeEventListener("keydown", handleEscape);
      desktop.removeEventListener("change", close);
      if (!desktop.matches) trigger?.focus();
    };
  }, [mobileNavOpen]);
  const [toast, setToast] = useState<{ message: string; isError: boolean } | null>(null);

  const notify = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let active = true;
    async function restore() {
      const { accessToken: storedAccess } = getStoredAdminTokens();

      if (storedAccess) {
        try {
          const me = await fetchCurrentUser(storedAccess, "admin");
          if (me.user.role === "product_owner") {
            if (active) {
              setAccessToken(storedAccess);
              setUser(me.user);
              setTenant(me.tenant);
            }
            return;
          }
        } catch {
          // Access token expired; fall through to refresh.
        }
      }

      try {
        const refreshed = await refreshAuthTokens("admin");
        if (refreshed.user.role === "product_owner") {
          saveStoredAdminTokens(refreshed.access_token);
          if (active) {
            setAccessToken(refreshed.access_token);
            setUser(refreshed.user);
            setTenant(refreshed.tenant);
          }
          return;
        }
        await logoutSession("admin");
      } catch {
        clearStoredAdminTokens();
      }
      clearStoredAdminTokens();
    }

    void restore().finally(() => {
      if (active) setChecking(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = useCallback(async (email: string, password: string, totpCode?: string) => {
    setAuthError("");
    try {
      const resp = await loginWithPassword(PLATFORM_DOMAIN, email, password, totpCode, "admin");
      if (resp.user.role !== "product_owner") {
        await logoutSession("admin");
        setAuthError("Access denied. Only Product Owner accounts can sign in to the backoffice.");
        return;
      }
      saveStoredAdminTokens(resp.access_token);
      setAccessToken(resp.access_token);
      setUser(resp.user);
      setTenant(resp.tenant);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign in failed.");
    }
  }, []);

  const signOut = useCallback(async () => {
    await signOutAfterRevocation("admin", () => {
      clearStoredAdminTokens();
      setAccessToken(null);
      setUser(null);
      setTenant(null);
      queryClient.removeQueries({ queryKey: adminKeys.all });
    });
  }, [queryClient]);

  if (checking) {
    return (
      <WorkspaceLoadingScreen
        label="Restoring admin console"
        subtitle="Verifying platform administrator session..."
      />
    );
  }

  if (!accessToken || !user || !tenant) {
    return <AdminLoginView onLogin={handleLogin} authError={authError} />;
  }

  return (
    <AdminSessionContext.Provider value={{ accessToken, user, tenant, notify, signOut }}>
      <div className="admin-shell min-h-screen bg-[#f5f8f6] text-[#1b2b25]">
        {mobileNavOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/30 lg:hidden"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        <aside
          id="admin-navigation"
          aria-label="Admin navigation"
          className={`fixed inset-y-0 left-0 z-40 flex w-[252px] flex-col overflow-y-auto border-r border-[#e8eeea] bg-white px-3.5 py-6 transition-transform lg:translate-x-0 ${
            mobileNavOpen ? "translate-x-0" : "-translate-x-full max-lg:invisible"
          }`}
        >
          <div className="mb-6 flex items-center justify-between px-2">
            <Link href="/admin" onClick={() => setMobileNavOpen(false)} className="flex flex-col items-start gap-0.5">
              <Image
                src="/brand/logo.png"
                alt="Book-Keeper — Finance, in good order"
                width={2172}
                height={724}
                className="h-auto w-[204px]"
                unoptimized
              />
              <span className="pl-1 text-[11px] text-[#6b7d73]">Platform Backoffice</span>
            </Link>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="rounded-lg p-1 text-[#6b7d73] lg:hidden"
              ref={closeButton}
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex-1 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === "/admin"
                  ? pathname === "/admin"
                  : pathname?.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.985] motion-reduce:active:scale-100 ${
                    isActive
                      ? "bg-[#e9f6ef] font-semibold text-[#056b4b]"
                      : "text-[#4a5c53] hover:bg-[#f5f8f6] hover:text-[#16261e]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 border-t border-[#eff4f1] pt-3 text-xs text-[#6b7d73]">
            <Link href="/" className="block rounded-lg px-3 py-2 hover:bg-[#f5f8f6] hover:text-[#16261e]">
              ← Return to Workspace
            </Link>
          </div>
        </aside>

        <div inert={mobileNavOpen} className="lg:pl-[252px]">
          <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-[#e8eeea] bg-white/90 px-4 backdrop-blur lg:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="rounded-lg border border-[#e4ebe7] p-2 text-[#16261e] lg:hidden"
                ref={menuButton}
                aria-controls="admin-navigation"
                aria-expanded={mobileNavOpen}
                aria-label="Open navigation"
              >
                <Menu className="h-4 w-4" />
              </button>
              <span className="truncate text-xs font-medium text-[#6b7d73]" title={tenant.name}>
                {tenant.name}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2 [&_.top-profile-copy]:max-w-[14rem] [&_.top-profile-copy_strong]:truncate max-md:[&_.top-profile-copy]:hidden!">
              <Button
                aria-label="Refresh"
                size="sm"
                variant="secondary"
                onClick={() => void queryClient.invalidateQueries({ queryKey: adminKeys.all })}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Refresh</span>
              </Button>
              <NotificationBell accessToken={accessToken} authScope="admin" />
              <AccountMenu
                email={user.email}
                roleLabel="Product Owner"
                scopeLabel={tenant.name}
                initials={user.email.slice(0, 2).toUpperCase()}
                onOpenSecurity={() => router.push("/admin/security")}
                onSignOut={async () => {
                  try {
                    await signOut();
                  } catch (error) {
                    notify(
                      error instanceof Error ? `Sign out failed: ${error.message}` : "Sign out failed.",
                      true
                    );
                  }
                }}
              />
            </div>
          </header>

          <main className="mx-auto max-w-[1280px] px-4 pt-[29px] pb-6 lg:px-7 lg:pt-[29px] lg:pb-8">{children}</main>
        </div>

        {user.must_change_password && (
          <ForcePasswordChangeModal
            accessToken={accessToken}
            email={user.email}
            onCompleted={() => {
              setUser((prev) => (prev ? { ...prev, must_change_password: false } : prev));
              notify("Password updated.");
            }}
          />
        )}

        {toast && (
          <div
            role={toast.isError ? "alert" : "status"}
            className={`fixed right-5 bottom-5 z-50 rounded-xl border px-4 py-3 text-xs font-semibold backdrop-blur-md shadow-[var(--popover-shadow)] animate-[toast-enter_240ms_var(--ease-out)] ${
              toast.isError
                ? "border-[#fecaca] bg-[#fef2f2]/95 text-[#b91c1c]"
                : "border-[#ccebd9] bg-[#eaf7f1]/95 text-[#0b6e4f]"
            }`}
          >
            {toast.message}
          </div>
        )}
      </div>
    </AdminSessionContext.Provider>
  );
}
