"use client";

import { Suspense } from "react";
import { AdminSubscriptionsPanel } from "@/components/admin/admin-subscriptions-panel";
import { useAdminSession } from "@/components/admin/admin-shell";
import { useAdminFirms } from "@/hooks/use-admin-queries";

function AdminSubscriptionsContent() {
  const { accessToken, notify } = useAdminSession();
  const firmsQuery = useAdminFirms(accessToken);
  return (
    <AdminSubscriptionsPanel
      accessToken={accessToken}
      firms={firmsQuery.data?.firms ?? []}
      onNotify={notify}
    />
  );
}

export default function AdminSubscriptionsPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-[#eff4f1]" />}>
      <AdminSubscriptionsContent />
    </Suspense>
  );
}
