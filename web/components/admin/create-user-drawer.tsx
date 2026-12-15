"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, UserPlus } from "lucide-react";
import { adminCreateUser, type AuthTenant } from "@/lib/api/client";
import { generateCompliantPassword, strongPasswordSchema } from "@/lib/validation/schemas";
import { CustomSelect } from "../ui/custom-select";
import { Drawer } from "../ui/drawer";
import { PasswordStrengthChecklist } from "../ui/password-strength";
import { Button, Input } from "../ui/primitives";
import { ROLE_LABELS } from "./admin-types";

interface CreateUserDrawerProps {
  open: boolean;
  accessToken: string;
  firms: AuthTenant[];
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
  firms,
  defaultTenantId,
  onClose,
  onCreated,
  onNotify,
}: CreateUserDrawerProps) {
  const [tenantId, setTenantId] = useState(defaultTenantId || firms[0]?.id || "");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("firm_admin");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const effectiveTenantId = tenantId || defaultTenantId || firms[0]?.id || "";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!effectiveTenantId) {
      onNotify("Select a target firm first.", true);
      return;
    }
    const pwCheck = strongPasswordSchema.safeParse(password);
    if (!pwCheck.success) {
      onNotify(pwCheck.error.issues[0]?.message ?? "Password does not meet security guidelines.", true);
      return;
    }
    setSubmitting(true);
    try {
      await adminCreateUser(accessToken, {
        tenant_id: effectiveTenantId,
        email: email.trim(),
        password,
        role,
      });
      onNotify(`Created user ${email.trim()}.`);
      setEmail("");
      setPassword("");
      onCreated();
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create user.", true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Create User"
      subtitle="Provision a new account inside any registered firm with bcrypt cost 12."
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Target Firm</label>
          <CustomSelect
            ariaLabel="Target Firm"
            value={effectiveTenantId}
            placeholder="Select a firm"
            options={firms.map((f) => ({
              value: f.id,
              label: f.name,
              description: f.domain,
            }))}
            onChange={setTenantId}
            variant="form"
          />
        </div>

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
            onChange={setRole}
            variant="form"
          />
        </div>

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

        <div className="flex justify-end gap-2 pt-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            <UserPlus className="h-4 w-4" />
            {submitting ? "Creating..." : "Create User"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
