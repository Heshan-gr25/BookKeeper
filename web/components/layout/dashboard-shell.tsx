"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  BookOpen,
  FileText,
  Landmark,
  LayoutDashboard,
  Menu,
  ShieldCheck,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { AccountMenu } from "@/components/account-menu";
import { formatRoleLabel } from "@/components/admin/admin-types";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/accounts", label: "Chart of accounts", icon: Landmark },
  { href: "/journals", label: "Journal entries", icon: BookOpen },
  { href: "/approvals", label: "Approval queue", icon: ShieldCheck },
  { href: "/invoices", label: "Invoices", icon: FileText },
  { href: "/customers", label: "Customers", icon: UsersRound },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
];

export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { checking, accessToken, user, tenant, signOut } = useWorkspaceSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const canReviewApprovals = user?.permissions?.includes("journal:approve") ?? false;

  useEffect(() => {
    if (!checking && !accessToken) {
      router.replace("/login");
    }
  }, [checking, accessToken, router]);

  if (checking || !accessToken || !user || !tenant) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f8f6] text-sm text-[#6b7d73]">
        Loading workspace...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f8f6] text-[#1b2b25]">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[252px] flex-col border-r border-[#e8eeea] bg-white px-3.5 py-6 transition-transform lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-6 flex items-center justify-between px-2">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-[11px] bg-[#07865e] text-white shadow-[0_5px_12px_rgba(7,134,94,0.2)]">
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[16px] font-bold tracking-[-0.03em] text-[#16261e]">Book-Keeper</p>
              <p className="truncate text-[11px] text-[#6b7d73]">{tenant.name}</p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1 text-[#6b7d73] lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.filter((item) => item.href !== "/approvals" || canReviewApprovals).map((item) => {
            const Icon = item.icon;
            const isActive = item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors ${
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

        {user.role === "product_owner" && (
          <div className="mt-4 border-t border-[#eff4f1] pt-3 text-xs text-[#6b7d73]">
            <Link
              href="/admin"
              className="block rounded-lg px-3 py-2 font-medium text-[#07865e] hover:bg-[#e9f6ef]"
            >
              Open Platform Admin →
            </Link>
          </div>
        )}
      </aside>

      <div className="lg:pl-[252px]">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-[#e8eeea] bg-white/90 px-4 backdrop-blur lg:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#e4ebe7] p-2 text-[#16261e] lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-xs font-medium text-[#6b7d73]">
              {tenant.name} · {formatRoleLabel(user.role)}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {signOutError && (
              <p role="alert" className="max-w-[260px] text-right text-xs text-[#b91c1c]">
                {signOutError}
              </p>
            )}
            <AccountMenu
              email={user.email}
              roleLabel={formatRoleLabel(user.role)}
              scopeLabel={tenant.name}
              initials={user.email.slice(0, 2).toUpperCase()}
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

        <main className="mx-auto max-w-[1280px] p-4 lg:p-7">{children}</main>
      </div>
    </div>
  );
}
