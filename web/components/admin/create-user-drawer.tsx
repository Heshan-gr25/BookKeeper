"use client";

import { assignmentLevel, assignmentOptions } from "@/lib/assignment";
import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, UserPlus } from "lucide-react";
import { adminCreateUser, type AuthTenant } from "@/lib/api/client";
import { generateCompliantPassword, strongPasswordSchema } from "@/lib/validation/schemas";
import { CustomSelect } from "../ui/custom-select";
import { useCreationInvitation } from "../invite-user";
import { ResponsiveModal } from "../ui/responsive-modal";
import { PasswordStrengthChecklist } from "../ui/password-strength";
import { Button, Input } from "../ui/primitives";
import { ROLE_LABELS } from "./admin-types";

interface CreateUserDrawerProps {
  open: boolean;
  accessToken: string;
  tenants: AuthTenant[];
  defaultTenantId?: string;
  onClose: () => void;
  onCreated: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const ASSIGNABLE_ROLES = Object.entries(ROLE_LABELS)
  .filter(([value]) => value !== "product_owner")
  .map(([value, label]) => ({ value, label }));

export function CreateUserDrawer({
  open,
  accessToken,
  tenants,
  defaultTenantId,
  onClose,
  onCreated,
  onNotify,
}: CreateUserDrawerProps) {
  const [tenantId, setTenantId] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("firm_admin");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const choices = assignmentOptions(tenants, role);
  const level = assignmentLevel(role);
  const effectiveTenantId = choices.find(t => t.value === (tenantId || defaultTenantId))?.value ?? "";

  const invitation = useCreationInvitation(accessToken, "admin");
  function closeCreate() {
    if (submitting) return;
    invitation.reset();
    setTenantId("");
    onClose();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting || invitation.recovery) return;
    const initialPassword = invitation.enabled ? generateCompliantPassword(32) : password;
    if (!effectiveTenantId) {
      onNotify("Select the matching assignment first.", true);
      return;
    }
    const pwCheck = strongPasswordSchema.safeParse(initialPassword);
    if (!pwCheck.success) {
      onNotify(pwCheck.error.issues[0]?.message ?? "Password does not meet security guidelines.", true);
      return;
    }
    setSubmitting(true);
    try {
      const { user } = await adminCreateUser(accessToken, {
        tenant_id: effectiveTenantId,
        email: email.trim(),
        password: initialPassword,
        send_invitation: invitation.enabled,
        role,
      });
      const delivery = await invitation.deliver(user.id, user.email, user.invitation);
      if (delivery !== "fallback") {
        onNotify(delivery === "sent" ? `Created ${user.email} and sent an invitation.` : `Created user ${user.email}.`);
        invitation.reset();
        setTenantId("");
        onClose();
      }
      setEmail("");
      setPassword("");
      onCreated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create user.", true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ResponsiveModal
      open={open}
      onClose={closeCreate}
      title={invitation.recovery ? "User created" : "Create User"}
      subtitle={invitation.recovery ? "Share the invitation privately." : "Choose the account details and how the user will sign in."}
    >
      {invitation.recovery ?? (
        <form onSubmit={(e) => void handleSubmit(e)} >
          <fieldset disabled={submitting} className="min-w-0 space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Email Address</label>
          <Input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="e.g. accountant@firm.lk"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Role</label>
          <CustomSelect
            ariaLabel="Role"
            value={role}
            options={ASSIGNABLE_ROLES}
            onChange={value => { setRole(value); setTenantId(""); }}
            variant="form"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Assign to {level}</label>
          <CustomSelect ariaLabel={`Assign to ${level}`} value={effectiveTenantId} placeholder={`Select a ${level}`}
            options={choices} onChange={setTenantId} variant="form" />
          {!choices.length && <p className="mt-2 text-xs text-amber-800">No active {level} available for this role.</p>}
        </div>

        {invitation.toggle}
          {!invitation.enabled && (
          <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-semibold text-[#2b3d33]">Temporary Password</label>
            <button
              type="button"
              onClick={() => {
                setPassword(generateCompliantPassword());
                setShowPassword(true);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#07865e] hover:underline"
            >
              <KeyRound className="h-3 w-3" />
              Generate
            </button>
          </div>
          <div className="relative">
            <Input
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
          <PasswordStrengthChecklist password={password} />
        </div>
          )}
          <div className="flex justify-end gap-2 pt-3">
          <Button type="button" variant="secondary" onClick={closeCreate}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting || !effectiveTenantId}>
            <UserPlus className="h-4 w-4" />
            {submitting ? "Creating…" : invitation.enabled ? "Create & send invitation" : "Create User"}
          </Button>
        </div>
        </fieldset>
        </form>
      )}
    </ResponsiveModal>
  );
}
