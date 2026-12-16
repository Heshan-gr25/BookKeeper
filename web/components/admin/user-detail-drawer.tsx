"use client";

import { InviteUser } from "../invite-user";
import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, ShieldAlert, ShieldCheck, UserCog } from "lucide-react";
import {
  adminAssignTenant,
  adminResetUserPassword,
  adminUpdateUserRole,
  adminUpdateUserStatus,
} from "@/lib/api/admin";
import { assignmentLevel, assignmentOptions } from "@/lib/assignment";
import type { AuthTenant, AuthUser } from "@/lib/api/types";
import { CustomSelect } from "../ui/custom-select";
import { Drawer } from "../ui/drawer";
import { PasswordStrengthChecklist } from "../ui/password-strength";
import { Button, Input, StatusBadge } from "../ui/primitives";
import { generateCompliantPassword, strongPasswordSchema } from "@/lib/validation/schemas";
import { formatDateTime, formatRoleLabel, ROLE_LABELS } from "./admin-types";

interface UserDetailDrawerProps {
  user: AuthUser | null;
  tenants: AuthTenant[];
  currentUserId: string;
  accessToken: string;
  onClose: () => void;
  onChanged: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const ASSIGNABLE_ROLES = Object.entries(ROLE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export function UserDetailDrawer({
  user,
  tenants,
  currentUserId,
  accessToken,
  onClose,
  onChanged,
  onNotify,
}: UserDetailDrawerProps) {
  const [destination, setDestination] = useState("");
  const [moving, setMoving] = useState(false);
  const [issued, setIssued] = useState(false);
  const [moveRole, setMoveRole] = useState("");
  const choices = assignmentOptions(tenants, moveRole || user?.role);
  const current = tenants.find(t => t.id === user?.tenant_id);
  const mismatch = user && current && current.type !== assignmentLevel(user.role);
  async function moveUser() {
    if (!user || moving || user.id === currentUserId || !choices.some(t => t.value === destination)) return;
    setMoving(true);
    try {
      await adminAssignTenant(accessToken, user.id, destination, moveRole);
      onNotify(user.status === "pending" ? "Assignment updated. Replace the invitation before sharing it." : "Assignment updated. The user must sign in again.");
      onChanged();
      onClose();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Assignment could not be updated.", true);
    } finally {
      setMoving(false);
    }
  }

  const [role, setRole] = useState("viewer");
  const [savingRole, setSavingRole] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);

  useEffect(() => {
    if (user) {
      setIssued(false);
      setMoveRole(user.role);
      setDestination("");
      setRole(user.role);
      setNewPassword("");
      setShowPassword(false);
    }
  }, [user]);

  const isSelf = user?.id === currentUserId;

  async function handleSaveRole(e: FormEvent) {
    e.preventDefault();
    if (!user || isSelf) return;
    setSavingRole(true);
    try {
      await adminUpdateUserRole(accessToken, user.id, role);
      onNotify(`Updated ${user.email} role to ${formatRoleLabel(role)}.`);
      onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update role.", true);
    } finally {
      setSavingRole(false);
    }
  }

  async function handleToggleStatus() {
    if (!user || isSelf) return;
    const nextStatus = user.status === "active" ? "inactive" : "active";
    setUpdatingStatus(true);
    try {
      await adminUpdateUserStatus(accessToken, user.id, nextStatus);
      onNotify(`${user.email} marked ${nextStatus}.`);
      onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update user status.", true);
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!user || !newPassword.trim()) return;
    const pwCheck = strongPasswordSchema.safeParse(newPassword);
    if (!pwCheck.success) {
      onNotify(pwCheck.error.issues[0]?.message ?? "Password does not meet security guidelines.", true);
      return;
    }
    setResettingPassword(true);
    try {
      await adminResetUserPassword(accessToken, user.id, newPassword);
      onNotify(`Password reset for ${user.email}. Active sessions revoked.`);
      setNewPassword("");
      onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to reset password.", true);
    } finally {
      setResettingPassword(false);
    }
  }

  return (
    <Drawer
      open={Boolean(user)}
      onClose={onClose}
      title={user?.email ?? "User Details"}
      subtitle={
        user
          ? `${user.tenant_name || "Platform"} ${user.tenant_domain ? `(${user.tenant_domain})` : ""}`
          : undefined
      }
      headerBadge={user ? <StatusBadge status={user.status} /> : null}
    >
      {user && (
        <div className="space-y-5">
          {/* Identity Summary */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-3.5 text-xs">
            <div>
              <div className="font-semibold text-[#6b7d73]">Role</div>
              <div className="mt-1 font-bold text-[#16261e]">{formatRoleLabel(user.role)}</div>
            </div>
            <div>
              <div className="font-semibold text-[#6b7d73]">Last Login</div>
              <div className="mt-1 font-semibold text-[#16261e]">
                {user.last_login_at ? formatDateTime(user.last_login_at) : "Never"}
              </div>
            </div>
          </div>

          {/* Account Access */}
          {issued || user.status === "pending" ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-medium text-amber-900">
              {issued ? "Awaiting invitation acceptance" : user.invitation_state === "expired" ? "Invitation expired. Send a replacement." : user.invitation_state === "replacement_required" ? "A new invitation is required." : "Awaiting invitation acceptance"}
            </p>
          ) : (
            <div className="flex items-center justify-between rounded-xl border border-[#e8efeb] bg-white px-3.5 py-3">
              <div className="flex items-center gap-2 text-xs text-[#5c6f64]">
                {user.status === "active" ? (
                  <ShieldCheck className="h-4 w-4 text-[#07865e]" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-[#b91c1c]" />
                )}
                <span>
                  {isSelf
                    ? "This is your current active session."
                    : user.status === "active"
                      ? "Account is active and can sign in."
                      : "Account is deactivated or locked."}
                </span>
              </div>
              <Button
                size="sm"
                variant={user.status === "active" ? "danger" : "primary"}
                disabled={isSelf || user.role === "product_owner" || updatingStatus}
                onClick={() => void handleToggleStatus()}
              >
                {user.status === "active" ? "Deactivate" : "Activate"}
              </Button>
            </div>
          )}

          {!isSelf && user.role !== "product_owner" && (
            <section className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4 text-sm">
              <h3 className="font-bold">Role and assignment</h3>
              <CustomSelect ariaLabel="Assignment role" options={ASSIGNABLE_ROLES.filter(r => r.value !== "product_owner")} variant="form" value={moveRole} onChange={v => { setMoveRole(v); setDestination(""); }} />
              {mismatch && <p role="alert" className="text-amber-800">This role requires a {assignmentLevel(user.role)}. Correct the assignment to restore access.</p>}
              <CustomSelect ariaLabel="Change assignment" options={choices} variant="form"
                value={destination || (moveRole !== user.role || mismatch ? "" : user.tenant_id)} placeholder="Select assignment" onChange={setDestination} />
              <p className="text-xs text-[#52675d]">Moving this account ends existing sessions and invalidates outstanding links.</p>
              <Button type="button" variant="secondary" onClick={moveUser} disabled={!destination || destination === user.tenant_id || moving}>
                {moving ? "Saving…" : "Save assignment"}
              </Button>
            </section>
          )}

          {/* Change Role */}
          <form
            onSubmit={(e) => void handleSaveRole(e)}
            className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4"
          >
            <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16261e]">
              <UserCog className="h-4 w-4 text-[#07865e]" />
              Change Role
            </div>
            <CustomSelect
              ariaLabel="User role"
              value={role}
              options={ASSIGNABLE_ROLES.filter(r => assignmentLevel(r.value) === current?.type && r.value !== "product_owner")}
              onChange={setRole}
              variant="form"
              disabled={isSelf}
            />
            <Button
              type="submit"
              variant="secondary"
              className="w-full"
              disabled={isSelf || savingRole || role === user.role}
            >
              {savingRole ? "Updating..." : "Save Role"}
            </Button>
          </form>

          {!isSelf && user.role !== "product_owner" && !user.last_login_at && user.status !== "inactive" && user.must_change_password !== false && (
              <InviteUser key={user.id} id={user.id} scope="admin" accessToken={accessToken} onIssued={() => setIssued(true)} pending={issued || user.status === "pending"} />
            )}
            {/* Reset Password */}
          {!issued && user.status !== "pending" && !isSelf && user.role !== "product_owner" && (<form
            onSubmit={(e) => void handleResetPassword(e)}
            className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16261e]">
                <KeyRound className="h-4 w-4 text-[#07865e]" />
                Reset Password &amp; Unlock
              </div>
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
            </div>
            <p className="text-xs text-[#6b7d73]">
              Sets a new temporary password, clears any login lockout, and revokes active sessions.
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
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#6b7d73] hover:text-[#16261e]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <PasswordStrengthChecklist password={newPassword} />
            <Button type="submit" variant="primary" className="w-full" disabled={resettingPassword}>
              {resettingPassword ? "Resetting..." : "Reset Password"}
            </Button>
          </form>)}
        </div>
      )}
    </Drawer>
  );
}
