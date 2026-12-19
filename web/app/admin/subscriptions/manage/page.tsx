"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAdminSession } from "@/components/admin/admin-shell";
import { AdminSubscriptionDetailPanel } from "@/components/admin/admin-subscription-detail-panel";

function AdminSubscriptionManageContent() {
  const searchParams = useSearchParams();
  const tenantId = searchParams.get("tenant") ?? "";
  const { accessToken, notify } = useAdminSession();

  if (!tenantId) {
    return (
      <div className="rounded-2xl border border-[#e4ece7] bg-white p-8 text-center">
        <p className="text-sm font-semibold text-[#16261e]">No firm selected.</p>
        <p className="mt-1 text-xs text-[#6b7d73]">
          Choose a firm from the Subscriptions list to manage its plan and payments.
        </p>
        <Link
          href="/admin/subscriptions"
          className="mt-4 inline-flex items-center rounded-xl bg-[#07865e] px-4 py-2 text-xs font-semibold text-white no-underline hover:bg-[#056b4b]"
        >
          Back to Subscriptions
        </Link>
      </div>
    );
  }

  return (
    <AdminSubscriptionDetailPanel
      tenantId={tenantId}
      accessToken={accessToken}
      onNotify={notify}
    />
  );
}

export default function AdminSubscriptionManagePage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-[#eff4f1]" />}>
      <AdminSubscriptionManageContent />
    </Suspense>
  );
}
