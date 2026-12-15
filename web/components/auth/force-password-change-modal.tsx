"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { changePassword } from "@/lib/api/client";
import { changePasswordSchema } from "@/lib/validation/schemas";
import { PasswordStrengthChecklist } from "../ui/password-strength";
import { Button, Input } from "../ui/primitives";

interface ForcePasswordChangeModalProps {
  accessToken: string;
  email: string;
  onCompleted: () => void;
}

export function ForcePasswordChangeModal({
  accessToken,
  email,
  onCompleted,
}: ForcePasswordChangeModalProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = changePasswordSchema.safeParse({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please meet all password guidelines.");
      return;
    }
    setSubmitting(true);
    try {
      await changePassword(accessToken, parsed.data.currentPassword, parsed.data.newPassword);
      onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="modal"
        style={{ width: "min(100%, 440px)" }}
        role="dialog"
        aria-modal="true"
        aria-label="Set a new password"
      >
        <div className="mb-4 flex items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#eaf7f1] text-[#07865e]">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-[17px] font-bold tracking-[-0.02em] text-[#16261e]">
              Set your private password
            </h2>
            <p className="text-xs text-[#6b7d73]">{email}</p>
          </div>
        </div>

        <p className="mb-4 rounded-xl border border-[#dfeee5] bg-[#f4faf6] p-3 text-xs leading-relaxed text-[#3d5e4e]">
          <ShieldCheck className="mr-1.5 inline h-3.5 w-3.5 text-[#07865e]" />
          Your account was created or reset with a temporary password. Choose a new password you
          only know to continue.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
              Current (Temporary) Password
            </label>
            <Input
              type={showPass ? "text" : "password"}
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter temporary password"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
              New Password
            </label>
            <div className="relative">
              <Input
                type={showPass ? "text" : "password"}
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 chars, upper, lower, digit, symbol"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPass((p) => !p)}
                aria-label={showPass ? "Hide passwords" : "Show passwords"}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#6b7d73]"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <PasswordStrengthChecklist password={newPassword} alwaysShowRules />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
              Confirm New Password
            </label>
            <Input
              type={showPass ? "text" : "password"}
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#b91c1c]">
              {error}
            </p>
          )}

          <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
            {submitting ? "Updating password..." : "Update password & continue"}
          </Button>
        </form>
      </section>
    </div>
  );
}
