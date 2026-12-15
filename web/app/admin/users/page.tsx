"use client";

import { Suspense } from "react";
import { AdminUsersPanel } from "@/components/admin/admin-users-panel";
import { useAdminSession } from "@/components/admin/admin-shell";

function AdminUsersContent() {
  const { accessToken, user, notify } = useAdminSession();
  return <AdminUsersPanel accessToken={accessToken} currentUserId={user.id} onNotify={notify} />;
}

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-[#eff4f1]" />}>
      <AdminUsersContent />
    </Suspense>
  );
}
