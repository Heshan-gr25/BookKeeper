import type { ReactNode } from "react";
import { WorkspaceSessionProvider } from "@/features/auth/workspace-session";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export default function DashboardRouteLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceSessionProvider>
      <DashboardShell>{children}</DashboardShell>
    </WorkspaceSessionProvider>
  );
}
