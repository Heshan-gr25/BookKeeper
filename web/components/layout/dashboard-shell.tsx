"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CircleHelp, Menu, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { AccountMenu } from "@/components/account-menu";
import { DailyCloseReminderBanner } from "@/components/branch/daily-close-reminder-banner";
import { PinnedAnnouncementBanner } from "@/components/communications/pinned-announcement-banner";
import { NotificationBell } from "@/components/ui/notification-bell";
import { SessionReplacedModal } from "@/components/ui/session-replaced-modal";
import { formatRoleLabel } from "@/components/admin/admin-types";
import { WorkspaceLoadingScreen } from "@/components/ui/workspace-loading-screen";
import {
  getHrefForNavLabel,
  getNavLabelForPathname,
  getRouteForNavLabel,
  initialsFromEmail,
  mapApiRoleToUserRole,
  roleNavigation,
} from "@/features/workspace/dashboard-config";

export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { checking, accessToken, user, tenant, signOut } = useWorkspaceSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [activeQueryPage, setActiveQueryPage] = useState<string | null>(null);
  const [activeQueryBook, setActiveQueryBook] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    setActiveQueryPage(pathname === "/" ? params.get("page") : null);
    setActiveQueryBook(pathname === "/transactions" ? params.get("book") : null);
  }, [pathname]);

  useEffect(() => {
    if (!checking && !accessToken) {
      router.replace("/login");
    }
  }, [checking, accessToken, router]);

  if (checking || !accessToken || !user || !tenant) {
    return <WorkspaceLoadingScreen />;
  }

  const userRole = mapApiRoleToUserRole(user.role);
  const sections = roleNavigation[userRole] ?? [];
  const activeTitle =
    pathname === "/" && activeQueryPage
      ? activeQueryPage
      : getNavLabelForPathname(pathname);

  return (
    <div className={`workspace${mobileOpen ? " workspace-nav-open" : ""}`}>
      {mobileOpen && (
        <button
          className="mobile-backdrop"
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className="sidebar">
        <div className="brand-lockup">
          <Link href="/" className="flex min-w-0 flex-1 items-center">
            <Image
              src="/brand/logo.png"
              alt="Book-Keeper — Finance, in good order"
              width={2172}
              height={724}
              className="h-auto w-full max-w-[190px]"
              unoptimized
            />
          </Link>
          <button
            type="button"
            className="icon-button sidebar-close"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="workspace-picker">
          <div className="workspace-avatar">
            {tenant.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="workspace-details">
            <strong>{tenant.name}</strong>
            <span>
              {userRole} · {tenant.type ?? "tenant"}
            </span>
          </div>
        </div>

        <nav className="main-navigation" aria-label="Main navigation">
          {sections.map((section) => (
            <div className="nav-section" key={section.title}>
              <p className="nav-section-title">{section.title}</p>
              {section.items.map(({ label, icon: Icon }) => {
                const directRoute = getRouteForNavLabel(label);
                const href = getHrefForNavLabel(label);
                const [routePath, routeQuery] = (directRoute ?? "").split("?");
                const routeBook = routeQuery ? new URLSearchParams(routeQuery).get("book") : null;
                const isActive =
                  pathname === "/"
                    ? activeQueryPage
                      ? activeQueryPage === label
                      : label === "Dashboard"
                    : routeBook
                      ? pathname === routePath && activeQueryBook === routeBook
                      : Boolean(routePath && routePath !== "/" && pathname?.startsWith(routePath));
                return (
                  <Link
                    key={label}
                    href={href}
                    onClick={() => {
                      setMobileOpen(false);
                      if (!directRoute) {
                        setActiveQueryPage(label);
                        setActiveQueryBook(null);
                      } else if (directRoute === "/") {
                        setActiveQueryPage(null);
                        setActiveQueryBook(null);
                      } else if (routeBook) {
                        setActiveQueryBook(routeBook);
                        setActiveQueryPage(null);
                      }
                    }}
                    className={`nav-link${isActive ? " active" : ""}`}
                    aria-current={isActive ? "page" : undefined}
                  >
                    <Icon size={18} strokeWidth={1.8} />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          {user.role === "product_owner" ? (
            <Link
              href="/admin"
              className="help-card"
              onClick={() => setMobileOpen(false)}
            >
              <div className="help-icon">
                <CircleHelp size={17} />
              </div>
              <div>
                <strong>Platform Admin</strong>
                <span>Open admin console</span>
              </div>
            </Link>
          ) : (
            <div className="help-card">
              <div className="help-icon">
                <CircleHelp size={17} />
              </div>
              <div>
                <strong>Need a hand?</strong>
                <span>Visit the help centre</span>
              </div>
            </div>
          )}
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div className="breadcrumb">
              <span>Workspace</span>
              <span className="breadcrumb-divider">/</span>
              {pathname.endsWith("/new") ? (
                <>
                  <Link
                    href={pathname.replace(/\/new$/, "") || "/"}
                    className="transition-colors hover:text-[#16261e]"
                  >
                    {activeTitle}
                  </Link>
                  <span className="breadcrumb-divider">/</span>
                  <strong>New</strong>
                </>
              ) : (
                <strong>{activeTitle}</strong>
              )}
            </div>
          </div>

          <div className="topbar-actions">
            {signOutError && (
              <p role="alert" className="max-w-[260px] text-right text-xs text-[#b91c1c]">
                {signOutError}
              </p>
            )}
            {accessToken && <NotificationBell accessToken={accessToken} authScope="workspace" />}
            <AccountMenu
              email={user.email}
              roleLabel={formatRoleLabel(user.role)}
              scopeLabel={tenant.name}
              initials={initialsFromEmail(user.email)}
              onSignOut={async () => {
                setSignOutError("");
                try {
                  await signOut();
                  router.replace("/login");
                } catch (error) {
                  setSignOutError(
                    error instanceof Error ? `Sign out failed: ${error.message}` : "Sign out failed."
                  );
                }
              }}
            />
          </div>
        </header>

        <SessionReplacedModal />
        <PinnedAnnouncementBanner />
        <DailyCloseReminderBanner />

        {pathname === "/" ? (
          children
        ) : (
          <div className="w-full px-4 pt-[29px] pb-6 md:px-7 md:pt-[29px] md:pb-8">{children}</div>
        )}
      </main>
    </div>
  );
}
