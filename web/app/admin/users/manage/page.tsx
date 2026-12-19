"use client";

import Link from "next/link";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  UserCog,
} from "lucide-react";
import { useAdminSession } from "@/components/admin/admin-shell";
import { useAdminUsers, useAssignmentTenants } from "@/hooks/use-admin-queries";
import {
  adminAssignTenant,
  adminResetUserPassword,
  adminUpdateUserRole,
  adminUpdateUserStatus,
} from "@/lib/api/admin";
import { assignmentLevel, assignmentOptions } from "@/lib/assignment";
import { InviteUser } from "@/components/invite-user";
import { CustomSelect } from "@/components/ui/custom-select";
import { PasswordStrengthChecklist } from "@/components/ui/password-strength";
import { Button, Card, Input, StatusBadge } from "@/components/ui/primitives";
import { generateCompliantPassword, strongPasswordSchema } from "@/lib/validation/schemas";
import { formatDateTime, formatRoleLabel, ROLE_LABELS } from "@/components/admin/admin-types";

const ASSIGNABLE_ROLES = Object.entries(ROLE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

function ManageUserContent() {
  const searchParams = useSearchParams();
  const userId = searchParams.get("id") ?? "";
  const { accessToken, user: currentUser, notify } = useAdminSession();

  const usersQuery = useAdminUsers(accessToken);
  const tenantsQuery = useAssignmentTenants(accessToken);

  const users = usersQuery.data?.users ?? [];
  const tenants = tenantsQuery.data?.tenants ?? [];
  const targetUser = users.find((u) => u.id === userId) ?? null;

  const [moveRole, setMoveRole] = useState("");
  const [destination, setDestination] = useState("");
  const [moving, setMoving] = useState(false);
  const [issued, setIssued] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    if (targetUser) {
      setMoveRole(targetUser.role);
      setDestination("");
      setIssued(false);
      setNewPassword("");
      setShowPassword(false);
    }
  }, [targetUser]);

  if (!userId) {
    return (
      <Card className="mx-auto max-w-2xl p-8 text-center">
        <p className="text-sm font-bold text-[#16261e]">No user selected</p>
        <p className="mt-1 text-xs text-[#6b7d73]">
          Choose a user from System Users to manage their role, scope, or security settings.
        </p>
        <Link
          href="/admin/users"
          className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[#07865e] px-4 text-xs font-semibold text-white no-underline hover:bg-[#056b4b]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to System Users
        </Link>
      </Card>
    );
  }

  if (usersQuery.isLoading || tenantsQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="h-8 w-56 animate-pulse rounded-xl bg-[#eff4f1]" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-[#eff4f1]" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-[#eff4f1]" />
      </div>
    );
  }

  if (!targetUser) {
    return (
      <Card className="mx-auto max-w-2xl p-8 text-center">
        <p className="text-sm font-bold text-[#16261e]">User not found</p>
        <p className="mt-1 text-xs text-[#6b7d73]">
          This account may have been removed or is outside your platform scope.
        </p>
        <Link
          href="/admin/users"
          className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[#07865e] px-4 text-xs font-semibold text-white no-underline hover:bg-[#056b4b]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to System Users
        </Link>
      </Card>
    );
  }

  const isSelf = targetUser.id === currentUser.id;
  const isProductOwner = targetUser.role === "product_owner";
  const choices = assignmentOptions(tenants, moveRole || targetUser.role);
  const currentTenant = tenants.find((t) => t.id === targetUser.tenant_id);
  const mismatch = currentTenant && currentTenant.type !== assignmentLevel(targetUser.role);
  const effectiveDestination =
    destination || (moveRole === targetUser.role && !mismatch ? targetUser.tenant_id : "");
  const roleOrTenantChanged = Boolean(
    effectiveDestination &&
      (moveRole !== targetUser.role || effectiveDestination !== targetUser.tenant_id),
  );

  async function handleSaveAssignment() {
    if (!targetUser || moving || isSelf || !roleOrTenantChanged) return;
    setMoving(true);
    try {
      if (effectiveDestination === targetUser.tenant_id && moveRole !== targetUser.role) {
        await adminUpdateUserRole(accessToken, targetUser.id, moveRole);
        notify(`Updated ${targetUser.email} to ${formatRoleLabel(moveRole)}.`);
      } else {
        await adminAssignTenant(accessToken, targetUser.id, effectiveDestination, moveRole);
        notify(
          targetUser.status === "pending"
            ? "Assignment updated. Replace the invitation before sharing it."
            : "Assignment updated. The user must sign in again.",
        );
      }
      await usersQuery.refetch();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Assignment could not be updated.", true);
    } finally {
      setMoving(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!targetUser) return;
    const parsed = strongPasswordSchema.safeParse(newPassword);
    if (!parsed.success) {
      notify(parsed.error.issues[0]?.message ?? "Password does not meet security policy.", true);
      return;
    }
    setResettingPassword(true);
    try {
      await adminResetUserPassword(accessToken, targetUser.id, newPassword);
      notify(`Password reset for ${targetUser.email}. Active sessions revoked.`);
      setNewPassword("");
      await usersQuery.refetch();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to reset password.", true);
    } finally {
      setResettingPassword(false);
    }
  }

  async function handleToggleStatus() {
    if (!targetUser || isSelf || isProductOwner) return;
    const next = targetUser.status === "active" ? "inactive" : "active";
    setUpdatingStatus(true);
    try {
      await adminUpdateUserStatus(accessToken, targetUser.id, next);
      notify(`${targetUser.email} marked ${next}.`);
      await usersQuery.refetch();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to update account status.", true);
    } finally {
      setUpdatingStatus(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8">
      {/* Breadcrumb */}
      <nav className="flex flex-wrap items-center gap-2 text-xs text-[#6b7d73]">
        <Link
          href="/admin/users"
          className="inline-flex items-center gap-1.5 font-semibold text-[#53645b] no-underline transition-colors hover:text-[#07865e]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          System Users
        </Link>
        <span>/</span>
        <span className="truncate font-semibold text-[#16261e]">{targetUser.email}</span>
      </nav>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0 break-all text-xl font-bold tracking-[-0.025em] text-[#16261e] sm:text-2xl">
              {targetUser.email}
            </h1>
            <StatusBadge status={targetUser.status} />
          </div>
          <p className="mt-1 text-xs text-[#6b7d73]">
            Manage role permissions, tenant scope assignment, password security, and account status.
          </p>
        </div>
      </div>

      {/* 3-Card Responsive Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Current Role</span>
            <UserCog className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-base font-bold text-[#16261e]">
            {formatRoleLabel(targetUser.role)}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Assigned Scope</span>
            <Building2 className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 truncate text-base font-bold text-[#16261e]">
            {targetUser.tenant_name || currentTenant?.name || "Unassigned"}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Last Sign-In</span>
            <Clock className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-base font-bold text-[#16261e]">
            {targetUser.last_login_at ? formatDateTime(targetUser.last_login_at) : "Never"}
          </div>
        </Card>
      </div>

      {/* 2-Column Responsive Management Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Role & Scope Assignment */}
        <Card className="flex flex-col justify-between p-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-[15px] font-bold text-[#16261e]">
              <UserCog className="h-4 w-4 text-[#07865e]" />
              Role &amp; Scope Assignment
            </div>

            {!isSelf && !isProductOwner ? (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Role</label>
                  <CustomSelect
                    ariaLabel="Assignment role"
                    options={ASSIGNABLE_ROLES.filter((r) => r.value !== "product_owner")}
                    variant="form"
                    value={moveRole}
                    onChange={(v) => {
                      setMoveRole(v);
                      setDestination("");
                    }}
                  />
                </div>

                {mismatch && (
                  <p
                    role="alert"
                    className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
                  >
                    This role requires a {assignmentLevel(targetUser.role)}. Select a matching
                    assignment below to restore access.
                  </p>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                    Assigned {assignmentLevel(moveRole || targetUser.role)}
                  </label>
                  <CustomSelect
                    ariaLabel="Change assignment"
                    options={choices}
                    variant="form"
                    value={effectiveDestination}
                    placeholder="Select assignment"
                    onChange={setDestination}
                  />
                </div>

                <p className="text-[11px] text-[#6b7d73]">
                  Changing role or scope ends existing active sessions for this user.
                </p>
              </>
            ) : (
              <p className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4 text-xs text-[#53645b]">
                {isSelf
                  ? "You cannot modify your own role or scope assignment."
                  : "Platform Product Owner roles are managed at the platform level."}
              </p>
            )}
          </div>

          {!isSelf && !isProductOwner && (
            <div className="mt-5">
              <Button
                type="button"
                variant="primary"
                className="h-11 w-full"
                onClick={() => void handleSaveAssignment()}
                disabled={!roleOrTenantChanged || moving}
              >
                {moving ? "Saving..." : "Save Assignment"}
              </Button>
            </div>
          )}
        </Card>

        {/* Security & Password */}
        <Card className="flex flex-col justify-between p-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[15px] font-bold text-[#16261e]">
                <KeyRound className="h-4 w-4 text-[#07865e]" />
                Security &amp; Password
              </div>
              {!issued && targetUser.status !== "pending" && !isSelf && !isProductOwner && (
                <button
                  type="button"
                  onClick={() => {
                    setNewPassword(generateCompliantPassword());
                    setShowPassword(true);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-[#07865e] hover:underline"
                >
                  <KeyRound className="h-3 w-3" />
                  Generate
                </button>
              )}
            </div>

            {!isSelf &&
              !isProductOwner &&
              !targetUser.last_login_at &&
              targetUser.status !== "inactive" &&
              targetUser.must_change_password !== false && (
                <InviteUser
                  key={targetUser.id}
                  id={targetUser.id}
                  scope="admin"
                  accessToken={accessToken}
                  onIssued={() => setIssued(true)}
                  pending={issued || targetUser.status === "pending"}
                />
              )}

            {!issued && targetUser.status !== "pending" && !isSelf && !isProductOwner ? (
              <form onSubmit={(e) => void handleResetPassword(e)} className="space-y-3">
                <p className="text-xs text-[#6b7d73]">
                  Sets a new temporary password, clears any login lockout, and revokes active
                  sessions.
                </p>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 chars, upper, lower, digit, symbol"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#6b7d73] hover:text-[#16261e]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <PasswordStrengthChecklist password={newPassword} />
                <Button
                  type="submit"
                  variant="primary"
                  className="h-11 w-full"
                  disabled={resettingPassword || newPassword.trim().length < 8}
                >
                  {resettingPassword ? "Resetting..." : "Reset Password"}
                </Button>
              </form>
            ) : (
              <p className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4 text-xs text-[#53645b]">
                {isSelf
                  ? "Use your top-right account menu to change your own password."
                  : "Password reset becomes available once the user accepts their invitation."}
              </p>
            )}
          </div>
        </Card>
      </div>

      {/* Account Status / Danger Zone */}
      <Card
        className={`p-5 ${
          targetUser.status === "active" && !isSelf && !isProductOwner
            ? "border-[#fecaca] bg-[#fef2f2]/40"
            : ""
        }`}
      >
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            {targetUser.status === "active" ? (
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#07865e]" />
            ) : (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#b91c1c]" />
            )}
            <div>
              <h2 className="m-0 text-sm font-bold text-[#16261e]">
                {targetUser.status === "active"
                  ? "Account Active"
                  : targetUser.status === "pending"
                    ? "Invitation Pending"
                    : "Account Deactivated"}
              </h2>
              <p className="mt-0.5 text-xs text-[#5c6f64]">
                {isSelf
                  ? "This is your current active session."
                  : targetUser.status === "active"
                    ? "Deactivating immediately blocks sign-in and revokes all active device sessions."
                    : "Reactivating restores workspace sign-in access for this user."}
              </p>
            </div>
          </div>

          {!issued && targetUser.status !== "pending" && (
            <Button
              variant={targetUser.status === "active" ? "danger" : "primary"}
              className="h-11 w-full shrink-0 sm:w-auto"
              disabled={isSelf || isProductOwner || updatingStatus}
              onClick={() => void handleToggleStatus()}
            >
              {targetUser.status === "active" ? "Deactivate Account" : "Activate Account"}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

export default function AdminUserManagePage() {
  return (
    <Suspense fallback={<div className="mx-auto h-48 max-w-4xl animate-pulse rounded-2xl bg-[#eff4f1]" />}>
      <ManageUserContent />
    </Suspense>
  );
}
