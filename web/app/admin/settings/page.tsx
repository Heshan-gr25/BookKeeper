"use client";

import { AdminSettingsPanel } from "@/components/admin/admin-settings-panel";
import { useAdminSession } from "@/components/admin/admin-shell";

export default function AdminSettingsPage() {
  const { accessToken, notify } = useAdminSession();
  return <AdminSettingsPanel accessToken={accessToken} onNotify={notify} />;
}
