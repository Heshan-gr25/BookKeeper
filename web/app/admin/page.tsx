"use client";

import { AdminOverviewPanel } from "@/components/admin/admin-overview-panel";
import { useAdminSession } from "@/components/admin/admin-shell";

export default function AdminOverviewPage() {
  const { accessToken } = useAdminSession();
  return <AdminOverviewPanel accessToken={accessToken} />;
}
