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
  const [activeTab, setActiveTab] = useState<"access" | "security" | "status">("access");
  const choices = assignmentOptions(tenants, moveRole || user?.role);
  const current = tenants.find(t => t.id === user?.tenant_id);
  const mismatch = user && current && current.type !== assignmentLevel(user.role);
  const effectiveDestination = destination || (moveRole === user?.role && !mismatch ? (user?.tenant_id ?? "") : "");
  const roleOrTenantChanged = Boolean(
    user && effectiveDestination && (moveRole !== user.role || effectiveDestination !== user.tenant_id)
  );
  async function moveUser() {
    if (!user || moving || user.id === currentUserId || !roleOrTenantChanged) return;
    setMoving(true);
    try {
      if (effectiveDestination === user.tenant_id && moveRole !== user.role) {
        await adminUpdateUserRole(accessToken, user.id, moveRole);
        onNotify(`Updated ${user.email} to ${formatRoleLabel(moveRole)}.`);
      } else {
        await adminAssignTenant(accessToken, user.id, effectiveDestination, moveRole);
        onNotify(user.status === "pending" ? "Assignment updated. Replace the invitation before sharing it." : "Assignment updated. The user must sign in again.");
      }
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

          {/* 3 Compact Pill Tabs */}
          <div className="flex items-center gap-1 rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-1">
            {[
              { id: "access" as const, label: "Role & Assignment" },
              { id: "security" as const, label: "Security & Password" },
              { id: "status" as const, label: "Account Status" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex-1 cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === t.id
                    ? "bg-[#07865e] text-white shadow-xs"
                    : "bg-transparent text-[#53645b] hover:text-[#16261e]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* TAB 1: ROLE & ASSIGNMENT */}
          {activeTab === "access" && (
            !isSelf && user.role !== "product_owner" ? (
              <section className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4 text-sm">
                <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16261e]">
                  <UserCog className="h-4 w-4 text-[#07865e]" />
                  Role &amp; Scope Assignment
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#53645b]">Role</label>
                  <CustomSelect
                    ariaLabel="Assignment role"
                    options={ASSIGNABLE_ROLES.filter(r => r.value !== "product_owner")}
                    variant="form"
                    value={moveRole}
                    onChange={v => { setMoveRole(v); setDestination(""); }}
                  />
                </div>
                {mismatch && (
                  <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                    This role requires a {assignmentLevel(user.role)}. Select a matching assignment below to restore access.
                  </p>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#53645b]">
                    Assigned {assignmentLevel(moveRole || user.role)}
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
                <Button
                  type="button"
                  variant="primary"
                  className="w-full"
                  onClick={() => void moveUser()}
                  disabled={!roleOrTenantChanged || moving}
                >
                  {moving ? "Saving..." : "Save Assignment"}
                </Button>
              </section>
            ) : (
              <div className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4 text-xs text-[#53645b]">
                {isSelf
                  ? "You cannot change your own role or scope assignment."
                  : "Platform Product Owner roles are managed at the platform level."}
              </div>
            )
          )}

          {/* TAB 2: SECURITY & PASSWORD */}
          {activeTab === "security" && (
            <div className="space-y-3">
              {!isSelf && user.role !== "product_owner" && !user.last_login_at && user.status !== "inactive" && user.must_change_password !== false && (
                <InviteUser key={user.id} id={user.id} scope="admin" accessToken={accessToken} onIssued={() => setIssued(true)} pending={issued || user.status === "pending"} />
              )}
              {!issued && user.status !== "pending" && !isSelf && user.role !== "product_owner" ? (
                <form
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
                  <Button
                    type="submit"
                    variant="primary"
                    className="w-full"
                    disabled={resettingPassword || newPassword.trim().length < 8}
                  >
                    {resettingPassword ? "Resetting..." : "Reset Password"}
                  </Button>
                </form>
              ) : (
                <div className="rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4 text-xs text-[#53645b]">
                  {isSelf
                    ? "Use your account menu to change your own password."
                    : "Password reset is available once the user accepts their invitation."}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: ACCOUNT STATUS (DANGER ZONE) */}
          {activeTab === "status" && (
            issued || user.status === "pending" ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-medium text-amber-900">
                {issued ? "Awaiting invitation acceptance" : user.invitation_state === "expired" ? "Invitation expired. Send a replacement in Security & Password." : user.invitation_state === "replacement_required" ? "A new invitation is required." : "Awaiting invitation acceptance"}
              </p>
            ) : (
              <div className={`rounded-xl border p-4 ${user.status === "active" ? "border-[#fecaca] bg-[#fef2f2]/50" : "border-[#e8efeb] bg-white"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs">
                    {user.status === "active" ? (
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#07865e]" />
                    ) : (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b91c1c]" />
                    )}
                    <div>
                      <div className="font-bold text-[#16261e]">
                        {user.status === "active" ? "Account Active" : "Account Deactivated"}
                      </div>
                      <p className="mt-0.5 text-[#5c6f64]">
                        {isSelf
                          ? "This is your current active session."
                          : user.status === "active"
                            ? "Deactivating immediately blocks sign-in and revokes all active sessions."
                            : "Reactivating restores workspace access for this user."}
                      </p>
                    </div>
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
              </div>
            )
          )}
        </div>
      )}
    </Drawer>
  );
}
