"use client";

import { assignmentLevel, assignmentOptions } from "@/lib/assignment";
import { InviteUser, useCreationInvitation } from "../invite-user";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  UserPlus,
} from "lucide-react";
import {
  listWorkspaceTenants,
  listWorkspaceUsers,
  workspaceCreateUser,
  workspaceReassignUserTenant,
  workspaceResetUserPassword,
  workspaceUpdateUserRole,
  workspaceUpdateUserStatus,
} from "@/lib/api/workspace";
import type { ApiRole, AuthTenant, AuthUser } from "@/lib/api/types";
import { formatDateTime, formatRoleLabel, ROLE_LABELS } from "../admin/admin-types";
import { CustomSelect } from "../ui/custom-select";
import { DataTable, type DataTableColumn } from "../ui/data-table";
import { Drawer } from "../ui/drawer";
import { ResponsiveModal } from "../ui/responsive-modal";
import { PasswordStrengthChecklist } from "../ui/password-strength";
import { Button, Card, Input, PageHeader, StatusBadge } from "../ui/primitives";
import { generateCompliantPassword, strongPasswordSchema } from "@/lib/validation/schemas";

interface FirmUsersPanelProps {
  accessToken: string;
  currentUserId: string;
  actorRole: ApiRole;
  actorTenant: AuthTenant | null;
  onNotify: (message: string) => void;
}

const ROLE_RANK: Record<string, number> = {
  product_owner: 100,
  firm_admin: 80,
  business_owner: 70,
  branch_admin: 60,
  accountant: 40,
  cashier: 20,
  salesperson: 20,
  viewer: 10,
};

export function FirmUsersPanel({
  accessToken,
  currentUserId,
  actorRole,
  actorTenant,
  onNotify,
}: FirmUsersPanelProps) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [tenants, setTenants] = useState<AuthTenant[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [branchFilter, setBranchFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  // Create drawer
  const [showCreate, setShowCreate] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPass, setShowNewPass] = useState(false);
  const [newRole, setNewRole] = useState("branch_admin");
  const [newTenantId, setNewTenantId] = useState("");
  const [creating, setCreating] = useState(false);

  // Manage drawer
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [editRole, setEditRole] = useState("viewer");
  const [editTenantId, setEditTenantId] = useState("");
  const [resetPass, setResetPass] = useState("");
  const [showResetPass, setShowResetPass] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const myRank = ROLE_RANK[actorRole] ?? 0;
  const assignableRoles = useMemo(
    () =>
      Object.entries(ROLE_LABELS)
        .filter(([code]) => (ROLE_RANK[code] ?? 0) < myRank)
        .map(([value, label]) => ({ value, label })),
    [myRank]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, tRes] = await Promise.all([
        listWorkspaceUsers(accessToken),
        listWorkspaceTenants(accessToken),
      ]);
      setUsers(uRes.users ?? []);
      const fetchedTenants = tRes.tenants ?? [];
      setTenants(fetchedTenants);

    } catch {
      onNotify("Could not load workspace users.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const tenantOptions = useMemo(() => {
    const list = tenants.length > 0 ? tenants : actorTenant ? [actorTenant] : [];
    return list.map((t) => ({
      value: t.id,
      label: t.name,
      description: t.type,
    }));
  }, [tenants, actorTenant]);

  const counts = useMemo(() => {
    let active = 0;
    let pending = 0;
    let inactive = 0;
    let admins = 0;
    for (const u of users) {
      if (u.status === "active") active++;
      else if (u.status === "pending") pending++;
      else inactive++;
      if (u.role === "firm_admin" || u.role === "business_owner" || u.role === "branch_admin") {
        admins++;
      }
    }
    return { total: users.length, active, pending, inactive, admins };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (branchFilter !== "all" && u.tenant_id !== branchFilter) return false;
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        (u.tenant_name ?? "").toLowerCase().includes(q)
      );
    });
  }, [users, search, branchFilter, roleFilter, statusFilter]);

  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? null,
    [users, selectedUserId]
  );

  useEffect(() => {
    if (selectedUser) {
      setIssued(false);
      setMoveRole(selectedUser.role);
      setEditRole(selectedUser.role);
      setEditTenantId(selectedUser.tenant_id);
      setResetPass("");
      setShowResetPass(false);
    }
  }, [selectedUser]);

  const available = tenants.length ? tenants : actorTenant ? [actorTenant] : [];
  const choices = assignmentOptions(available, newRole);
  const destination = choices.find(t => t.value === newTenantId)?.value ?? (choices.length === 1 ? choices[0].value : "");
  const [issued, setIssued] = useState(false);
  const [moveRole, setMoveRole] = useState("");
  const moveOptions = assignmentOptions(available, moveRole || selectedUser?.role);
  const invitation = useCreationInvitation(accessToken, "workspace");
  function closeCreate() {
    if (creating) return;
    invitation.reset();
    setShowCreate(false);
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    if (creating || invitation.recovery || !destination) return;
    const initialPassword = invitation.enabled ? generateCompliantPassword(32) : newPassword;
    const pwCheck = strongPasswordSchema.safeParse(initialPassword);
    if (!pwCheck.success) {
      onNotify(pwCheck.error.issues[0]?.message ?? "Password does not meet security guidelines.");
      return;
    }
    setCreating(true);
    try {
      const user = await workspaceCreateUser(accessToken, {
        email: newEmail.trim(),
        password: initialPassword,
        send_invitation: invitation.enabled,
        role: newRole,
        tenant_id: destination,
      });
      const delivery = await invitation.deliver(user.id, user.email, user.invitation);
      if (delivery !== "fallback") {
        onNotify(delivery === "sent" ? `Created ${user.email} and sent an invitation.` : `Created user ${user.email}.`);
        invitation.reset();
        setShowCreate(false);
      }
      setNewEmail("");
      setNewPassword("");
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create user.");
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveRole(e: FormEvent) {
    e.preventDefault();
    if (!selectedUser) return;
    setBusyAction(true);
    try {
      await workspaceUpdateUserRole(accessToken, selectedUser.id, editRole);
      onNotify(`Updated role for ${selectedUser.email}.`);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update role.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleReassignBranch(e: FormEvent) {
    e.preventDefault();
    if (!selectedUser || !editTenantId) return;
    setBusyAction(true);
    try {
      await workspaceReassignUserTenant(accessToken, selectedUser.id, editTenantId, moveRole);
      onNotify(`Reassigned ${selectedUser.email} to new branch/business.`);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to reassign branch.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleStatus() {
    if (!selectedUser) return;
    const next = selectedUser.status === "active" ? "inactive" : "active";
    setBusyAction(true);
    try {
      await workspaceUpdateUserStatus(accessToken, selectedUser.id, next);
      onNotify(`${selectedUser.email} marked ${next}.`);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update status.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!selectedUser || !resetPass.trim()) return;
    const pwCheck = strongPasswordSchema.safeParse(resetPass);
    if (!pwCheck.success) {
      onNotify(pwCheck.error.issues[0]?.message ?? "Password does not meet security guidelines.");
      return;
    }
    setBusyAction(true);
    try {
      await workspaceResetUserPassword(accessToken, selectedUser.id, resetPass);
      onNotify(`Password reset for ${selectedUser.email}.`);
      setResetPass("");
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to reset password.");
    } finally {
      setBusyAction(false);
    }
  }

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
        header: "Branch / Business",
        cell: ({ row }) => (
          <span className="font-medium text-[#1b2b25]">
            {row.original.tenant_name || actorTenant?.name || "—"}
          </span>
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
    [currentUserId, actorTenant?.name]
  );

  const isSelectedSelf = selectedUser?.id === currentUserId;
  const canManageSelected =
    Boolean(selectedUser) &&
    !isSelectedSelf &&
    (ROLE_RANK[selectedUser?.role ?? ""] ?? 0) < myRank;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users & Access"
        subtitle="Create staff accounts, assign users to businesses or branches, manage roles, and reset passwords."
        actions={
          assignableRoles.length > 0 ? (
            <Button
              variant="primary"
              onClick={() => {
                setNewRole(assignableRoles[0]?.value ?? "viewer");
                setNewTenantId("");
                setShowCreate(true);
              }}
            >
              <UserPlus className="h-4 w-4" />
              Create User
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Total Staff</div>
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
          <div className="text-xs font-medium text-[#6b7d73]">Pending</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#946200]">
            {counts.pending}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Inactive / Locked</div>
          <div className="mt-1 text-2xl font-bold tracking-[-0.03em] text-[#b91c1c]">
            {counts.inactive}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-[#6b7d73]">Managers</div>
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
              placeholder="Search by email or branch..."
              className="pl-9"
            />
          </div>
          {tenantOptions.length > 1 && (
            <div className="w-[190px]">
              <CustomSelect
                ariaLabel="Filter by branch"
                value={branchFilter}
                onChange={setBranchFilter}
                options={[{ value: "all", label: "All branches" }, ...tenantOptions]}
              />
            </div>
          )}
          <div className="w-[170px]">
            <CustomSelect
              ariaLabel="Filter by role"
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                { value: "all", label: "All roles" },
                ...Object.entries(ROLE_LABELS)
                  .filter(([code]) => code !== "product_owner")
                  .map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
          <div className="w-[150px]">
            <CustomSelect
              ariaLabel="Filter by status"
              value={statusFilter}
              onChange={setStatusFilter}
              align="right"
              options={[
                { value: "all", label: "All statuses" },
                { value: "active", label: "Active" },
                { value: "pending", label: "Pending" },
                { value: "inactive", label: "Inactive" },
              ]}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredUsers}
          loading={loading}
          pageSize={15}
          emptyTitle="No matching users"
          emptyDescription="Create a user or clear your filters."
        />
      </Card>

      {/* Create User Modal / Bottom Sheet */}
      <ResponsiveModal
        open={showCreate}
        onClose={closeCreate}
        title={invitation.recovery ? "User created" : "Create User"}
        subtitle={invitation.recovery ? "Share the invitation privately." : "Choose the account details and how the user will sign in."}
      >
        {invitation.recovery ?? (
        <form onSubmit={(e) => void handleCreateUser(e)} >
          <fieldset disabled={creating} className="min-w-0 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Email Address</label>
            <Input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="e.g. manager@firm.lk"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Role</label>
            <CustomSelect
              ariaLabel="Role"
              value={newRole}
              options={assignableRoles}
              onChange={value => { setNewRole(value); setNewTenantId(""); }}
              variant="form"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Assign to {assignmentLevel(newRole)}</label>
            <CustomSelect ariaLabel="Assign to organization" value={destination} placeholder="Select assignment"
              options={choices} onChange={setNewTenantId} variant="form" />
            {!choices.length && <p className="mt-2 text-xs text-amber-800">No active {assignmentLevel(newRole)} available for this role.</p>}
          </div>
          {invitation.toggle}
          {!invitation.enabled && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#2b3d33]">Temporary Password</label>
              <button
                type="button"
                onClick={() => {
                  setNewPassword(generateCompliantPassword());
                  setShowNewPass(true);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
              >
                <KeyRound className="h-3 w-3" />
                Generate
              </button>
            </div>
            <div className="relative">
              <Input
                type={showNewPass ? "text" : "password"}
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 chars, upper, lower, digit, symbol"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowNewPass((p) => !p)}
                aria-label={showNewPass ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#6b7d73]"
              >
                {showNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <PasswordStrengthChecklist password={newPassword} />
          </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={closeCreate}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={creating || !destination}>
              <UserPlus className="h-4 w-4" />
              {creating ? "Creating…" : invitation.enabled ? "Create & send invitation" : "Create User"}
            </Button>
          </div>
          </fieldset>
        </form>
      )}
      </ResponsiveModal>

      {/* Manage User Drawer */}
      <Drawer
        open={Boolean(selectedUser)}
        onClose={() => setSelectedUserId(null)}
        title={selectedUser?.email ?? "Manage User"}
        subtitle={selectedUser?.tenant_name || actorTenant?.name}
        headerBadge={selectedUser ? <StatusBadge status={selectedUser.status} /> : null}
      >
        {selectedUser && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-3.5 text-xs">
              <div>
                <div className="font-semibold text-[#6b7d73]">Current Role</div>
                <div className="mt-1 font-bold text-[#16261e]">
                  {formatRoleLabel(selectedUser.role)}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#6b7d73]">Last Login</div>
                <div className="mt-1 font-semibold text-[#16261e]">
                  {selectedUser.last_login_at ? formatDateTime(selectedUser.last_login_at) : "Never"}
                </div>
              </div>
            </div>

            {issued || selectedUser.status === "pending" ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-medium text-amber-900">
                {issued ? "Awaiting invitation acceptance" : selectedUser.invitation_state === "expired" ? "Invitation expired. Send a replacement." : selectedUser.invitation_state === "replacement_required" ? "A new invitation is required." : "Awaiting invitation acceptance"}
              </p>
            ) : (
              <div className="flex items-center justify-between rounded-xl border border-[#e8efeb] bg-white px-3.5 py-3">
                <div className="flex items-center gap-2 text-xs text-[#5c6f64]">
                  {selectedUser.status === "active" ? (
                    <ShieldCheck className="h-4 w-4 text-[#07865e]" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-[#b91c1c]" />
                  )}
                  <span>
                    {isSelectedSelf
                      ? "Your current active session."
                      : selectedUser.status === "active"
                        ? "Account is active."
                        : "Account is deactivated."}
                  </span>
                </div>
                {actorRole !== "branch_admin" && (<Button
                  size="sm"
                  variant={selectedUser.status === "active" ? "danger" : "primary"}
                  disabled={!canManageSelected || busyAction}
                  onClick={() => void handleToggleStatus()}
                >
                  {selectedUser.status === "active" ? "Deactivate" : "Activate"}
                </Button>)}
              </div>
            )}

            {tenantOptions.length > 1 && (
              <form
                onSubmit={(e) => void handleReassignBranch(e)}
                className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4"
              >
                <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16261e]">
                  <Building2 className="h-4 w-4 text-[#07865e]" />
                  Reassign Business / Branch
                </div>
                <CustomSelect ariaLabel="Assignment role" options={assignableRoles} variant="form" disabled={!canManageSelected} value={moveRole} onChange={v => { setMoveRole(v); setEditTenantId(""); }} />
                <CustomSelect
                  ariaLabel="Reassign Business or Branch"
                  value={editTenantId}
                  options={moveOptions}
                  onChange={setEditTenantId}
                  variant="form"
                  disabled={!canManageSelected}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  className="w-full"
                  disabled={!canManageSelected || busyAction || !editTenantId || editTenantId === selectedUser.tenant_id}
                >
                  Save Assignment
                </Button>
              </form>
            )}

            <form
              onSubmit={(e) => void handleSaveRole(e)}
              className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4"
            >
              <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16261e]">
                <UserCog className="h-4 w-4 text-[#07865e]" />
                Change Role
              </div>
              <CustomSelect
                ariaLabel="Change role"
                value={editRole}
                options={assignableRoles.filter(r => assignmentLevel(r.value) === assignmentLevel(selectedUser.role))}
                onChange={setEditRole}
                variant="form"
                disabled={!canManageSelected}
              />
              <Button
                type="submit"
                variant="secondary"
                className="w-full"
                disabled={!canManageSelected || busyAction || editRole === selectedUser.role}
              >
                Save Role
              </Button>
            </form>

            {canManageSelected && !selectedUser.last_login_at && selectedUser.status !== "inactive" && selectedUser.must_change_password !== false && (
              <InviteUser key={selectedUser.id} id={selectedUser.id} scope="workspace" accessToken={accessToken} onIssued={() => setIssued(true)} pending={issued || selectedUser.status === "pending"} />
            )}
            {!issued && selectedUser.status !== "pending" && canManageSelected && (<form
              onSubmit={(e) => void handleResetPassword(e)}
              className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16261e]">
                  <KeyRound className="h-4 w-4 text-[#07865e]" />
                  Reset Password &amp; Unlock
                </div>
                {canManageSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      setResetPass(generateCompliantPassword());
                      setShowResetPass(true);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-[#07865e] hover:underline"
                  >
                    <KeyRound className="h-3 w-3" />
                    Generate
                  </button>
                )}
              </div>
              <div className="relative">
                <Input
                  type={showResetPass ? "text" : "password"}
                  required
                  minLength={8}
                  value={resetPass}
                  onChange={(e) => setResetPass(e.target.value)}
                  placeholder="Min 8 chars, upper, lower, digit, symbol"
                  className="pr-10"
                  disabled={!canManageSelected}
                />
                <button
                  type="button"
                  onClick={() => setShowResetPass((p) => !p)}
                  aria-label={showResetPass ? "Hide password" : "Show password"}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#6b7d73]"
                >
                  {showResetPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <PasswordStrengthChecklist password={resetPass} />
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={!canManageSelected || busyAction}
              >
                Reset Password
              </Button>
            </form>)}
          </div>
        )}
      </Drawer>
    </div>
  );
}
