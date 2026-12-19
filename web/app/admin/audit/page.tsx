"use client";

import { AdminAuditPanel } from "@/components/admin/admin-audit-panel";
import { useAdminSession } from "@/components/admin/admin-shell";

export default function AdminAuditPage() {
  const { accessToken, notify } = useAdminSession();
  return <AdminAuditPanel accessToken={accessToken} onNotify={notify} />;
}
