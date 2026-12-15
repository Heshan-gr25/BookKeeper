"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAdminSession } from "@/components/admin/admin-shell";
import { TenantInspectorPanel } from "@/components/admin/tenant-inspector-panel";

function AdminFirmInspectContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  const { accessToken, notify } = useAdminSession();

  return (
    <TenantInspectorPanel
      tenantId={id}
      accessToken={accessToken}
      onNotify={notify}
    />
  );
}

export default function AdminFirmInspectPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-[#eff4f1]" />}>
      <AdminFirmInspectContent />
    </Suspense>
  );
}
