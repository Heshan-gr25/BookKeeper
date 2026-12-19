"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CircleHelp, Menu, X } from "lucide-react";
import { Suspense, type ReactNode, useEffect, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { AccountMenu } from "@/components/account-menu";
import { OpeningCashReminder } from "@/components/branch/opening-cash-reminder";
import { DailyCloseReminderBanner } from "@/components/branch/daily-close-reminder-banner";
import { PinnedAnnouncementBanner } from "@/components/communications/pinned-announcement-banner";
import { NotificationBell } from "@/components/ui/notification-bell";
import { SessionReplacedModal } from "@/components/ui/session-replaced-modal";
import { formatRoleLabel } from "@/components/admin/admin-types";
import { WorkspaceLoadingScreen } from "@/components/ui/workspace-loading-screen";
import {
  getHrefForNavLabel,
  getNavLabelForPathname,
  initialsFromEmail,
  mapApiRoleToUserRole,
  roleNavigation,
} from "@/features/workspace/dashboard-config";
import { getStatementTab, isWorkspaceHrefActive } from "@/features/workspace/navigation-state";

export function DashboardShell({ children }: { children: ReactNode }) {
  return <Suspense fallback={<WorkspaceLoadingScreen />}><DashboardShellContent>{children}</DashboardShellContent></Suspense>;
}

function DashboardShellContent({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { checking, accessToken, user, tenant, signOut } = useWorkspaceSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const activeQueryPage = searchParams.get("page");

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
      : pathname === "/statements"
        ? getStatementTab(searchParams) === "customers" ? "Customer statements" : "Supplier statements"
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
                const href = getHrefForNavLabel(label);
                const isActive = isWorkspaceHrefActive(href, pathname, searchParams);
                return (
                  <Link
                    key={label}
                    href={href}
                    onClick={() => {
                      setMobileOpen(false);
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
            <OpeningCashReminder />
            {accessToken && <NotificationBell userId={user.id} accessToken={accessToken} authScope="workspace" />}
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
