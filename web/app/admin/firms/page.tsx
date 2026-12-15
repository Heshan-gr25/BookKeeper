"use client";

import { AdminFirmsPanel } from "@/components/admin/admin-firms-panel";
import { useAdminSession } from "@/components/admin/admin-shell";

export default function AdminFirmsPage() {
  const { accessToken, notify } = useAdminSession();
  return <AdminFirmsPanel accessToken={accessToken} onNotify={notify} />;
}
