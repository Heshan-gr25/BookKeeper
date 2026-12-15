"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Search, UserCog, UserPlus } from "lucide-react";
import { useAdminFirms, useAdminUsers } from "@/hooks/use-admin-queries";
import type { AuthUser } from "@/lib/api/types";
import { CustomSelect } from "@/components/ui/custom-select";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { formatRoleLabel, ROLE_LABELS } from "./admin-types";
import { CreateUserDrawer } from "./create-user-drawer";
import { UserDetailDrawer } from "./user-detail-drawer";

interface AdminUsersPanelProps {
  accessToken: string;
  currentUserId: string;
  onNotify: (message: string, isError?: boolean) => void;
}

export function AdminUsersPanel({ accessToken, currentUserId, onNotify }: AdminUsersPanelProps) {
  const searchParams = useSearchParams();
  const initialTenant = searchParams.get("tenant") ?? "all";

  const [search, setSearch] = useState("");
  const [tenantFilter, setTenantFilter] = useState(initialTenant);
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showCreateDrawer, setShowCreateDrawer] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const usersQuery = useAdminUsers(accessToken);
  const firmsQuery = useAdminFirms(accessToken);
  const firms = firmsQuery.data?.firms ?? [];
  const allUsers = usersQuery.data?.users ?? [];

  useEffect(() => {
    if (initialTenant && initialTenant !== "all") {
      setTenantFilter(initialTenant);
    }
  }, [initialTenant]);

  const counts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let admins = 0;
    for (const u of allUsers) {
      if (u.status === "active") active++;
      else inactive++;
      if (u.role === "product_owner" || u.role === "firm_admin" || u.role === "branch_admin") {
        admins++;
      }
    }
    return { total: allUsers.length, active, inactive, admins };
  }, [allUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (tenantFilter !== "all" && u.tenant_id !== tenantFilter) return false;
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        (u.tenant_name ?? "").toLowerCase().includes(q) ||
        (u.tenant_domain ?? "").toLowerCase().includes(q)
      );
    });
  }, [allUsers, search, tenantFilter, roleFilter, statusFilter]);

  const selectedUser = useMemo(
    () => allUsers.find((u) => u.id === selectedUserId) ?? null,
    [allUsers, selectedUserId]
  );

  const columns = useMemo<DataTableColumn<AuthUser>[]>(
    () => [
      {
        accessorKey: "email",
        header: "User",
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#16261e]">{row.original.email}</div>
            {row.original.id === currentUserId && (
              <span className="text-[11px] font-medium text-[#07865e]">Current session</span>
            )}
          </div>
        ),
      },
      {
        accessorKey: "tenant_name",
        header: "Firm",
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-[#1b2b25]">
              {row.original.tenant_name || "Platform"}
            </div>
            {row.original.tenant_domain && (
              <code className="text-[11px] text-[#6b7d73]">{row.original.tenant_domain}</code>
            )}
          </div>
        ),
      },
      {
        accessorKey: "role",
        header: "Role",
        cell: ({ row }) => (
          <span className="text-[#4a5c53]">{formatRoleLabel(row.original.role)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: "actions",
        header: "Action",
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setSelectedUserId(row.original.id)}
          >
            <UserCog className="h-3.5 w-3.5" />
            Manage
          </Button>
        ),
      },
    ],
    [currentUserId]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Platform users"
        subtitle="Create user accounts across firms, manage roles, reset passwords, and control account access."
        actions={
          <Button variant="primary" onClick={() => setShowCreateDrawer(true)}>
            <UserPlus className="h-4 w-4" />
            Create User
          </Button>
        }
      />

      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Total Users</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#16261e]">
            {counts.total}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Active</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#07865e]">
            {counts.active}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Inactive / Locked</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#b91c1c]">
            {counts.inactive}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Administrators</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#16261e]">
            {counts.admins}
          </div>
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search users by email or firm..."
              className="pl-9"
            />
          </div>
          <div className="w-[200px]">
            <CustomSelect
              ariaLabel="Filter by firm"
              value={tenantFilter}
              onChange={setTenantFilter}
              options={[
                { value: "all", label: "All firms" },
                ...firms.map((f) => ({ value: f.id, label: f.name })),
              ]}
            />
          </div>
          <div className="w-[175px]">
            <CustomSelect
              ariaLabel="Filter by role"
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                { value: "all", label: "All roles" },
                ...Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
          <div className="w-[155px]">
            <CustomSelect
              ariaLabel="Filter by status"
              value={statusFilter}
              onChange={setStatusFilter}
              align="right"
              options={[
                { value: "all", label: "All statuses" },
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
                { value: "locked", label: "Locked" },
              ]}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredUsers}
          loading={usersQuery.isLoading}
          pageSize={15}
          emptyTitle="No matching users"
          emptyDescription="Create a new user or clear your filters."
        />
      </Card>

      <CreateUserDrawer
        open={showCreateDrawer}
        accessToken={accessToken}
        firms={firms}
        defaultTenantId={tenantFilter !== "all" ? tenantFilter : undefined}
        onClose={() => setShowCreateDrawer(false)}
        onCreated={() => void usersQuery.refetch()}
        onNotify={onNotify}
      />

      <UserDetailDrawer
        user={selectedUser}
        currentUserId={currentUserId}
        accessToken={accessToken}
        onClose={() => setSelectedUserId(null)}
        onChanged={() => void usersQuery.refetch()}
        onNotify={onNotify}
      />
    </div>
  );
}
