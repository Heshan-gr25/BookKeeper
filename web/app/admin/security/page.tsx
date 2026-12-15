"use client";

import { AdminSecurityPanel } from "@/components/admin/admin-security-panel";
import { useAdminSession } from "@/components/admin/admin-shell";
import { useApiHealth } from "@/hooks/use-admin-queries";

export default function AdminSecurityPage() {
  const { accessToken, user, tenant, notify } = useAdminSession();
  const healthQuery = useApiHealth(true);
  return (
    <AdminSecurityPanel
      accessToken={accessToken}
      user={user}
      tenant={tenant}
      health={healthQuery.data ?? null}
      onNotify={notify}
    />
  );
}
