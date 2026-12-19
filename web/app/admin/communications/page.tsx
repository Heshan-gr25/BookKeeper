"use client";

import { useAdminSession } from "@/components/admin/admin-shell";
import { CommunicationsConsole } from "@/components/communications/communications-console";

export default function AdminCommunicationsPage() {
  const { accessToken, notify } = useAdminSession();

  return (
    <CommunicationsConsole
      accessToken={accessToken}
      authScope="admin"
      eyebrow="PLATFORM COMMUNICATIONS"
      title="Platform Announcements & Broadcasts"
      subtitle="Send targeted notices, maintenance banners, and branded emails to selected firms, businesses, branches, or roles."
      onNotify={notify}
    />
  );
}
