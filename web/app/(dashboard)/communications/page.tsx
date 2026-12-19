"use client";

import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { CommunicationsConsole } from "@/components/communications/communications-console";

export default function WorkspaceCommunicationsPage() {
  const { accessToken, tenant } = useWorkspaceSession();
  const scopeLabel =
    tenant?.type === "firm"
      ? "FIRM COMMUNICATIONS"
      : tenant?.type === "business"
        ? "BUSINESS COMMUNICATIONS"
        : "BRANCH COMMUNICATIONS";

  if (!accessToken) return null;

  return (
    <CommunicationsConsole
      accessToken={accessToken}
      authScope="workspace"
      eyebrow={scopeLabel}
      title="Announcements & Broadcasts"
      subtitle={`Send targeted in-app notifications, pinned banners, and branded emails across ${tenant?.name ?? "your workspace"}.`}
    />
  );
}
