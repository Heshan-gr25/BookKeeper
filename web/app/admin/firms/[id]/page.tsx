"use client";

import { useParams } from "next/navigation";
import { useAdminSession } from "@/components/admin/admin-shell";
import { TenantInspectorPanel } from "@/components/admin/tenant-inspector-panel";

export default function AdminFirmDetailPage() {
  const params = useParams<{ id: string }>();
  const { accessToken, notify } = useAdminSession();

  return (
    <TenantInspectorPanel
      tenantId={params.id}
      accessToken={accessToken}
      onNotify={notify}
    />
  );
}
