import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin/admin-shell";

export default function AdminUsersLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
