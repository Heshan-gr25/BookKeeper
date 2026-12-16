"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { BookOpen, CheckCircle2, Eye, EyeOff, KeyRound } from "lucide-react";
import { PasswordStrengthChecklist } from "@/components/ui/password-strength";
import { Button, Card, Input } from "@/components/ui/primitives";
import { resetPasswordWithToken } from "@/lib/api/auth";
import { resetPasswordSchema } from "@/lib/validation/schemas";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";

  const [fromLink, setFromLink] = useState(false);
  const [token, setToken] = useState(initialToken);
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (fragment) {
      setToken(fragment);
      setFromLink(true);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  const invitation = token.startsWith("invite_");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = resetPasswordSchema.safeParse({
      token: token.trim(),
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check your password requirements.");
      return;
    }
    setSubmitting(true);
    try {
      await resetPasswordWithToken(parsed.data.token, parsed.data.newPassword);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset password.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f5f8f6] p-4">
      <Card className="w-full max-w-[420px] p-6">
        <div className="mb-5 flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-[11px] bg-[#07865e] text-white shadow-[0_5px_12px_rgba(7,134,94,0.2)]">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-[17px] font-bold tracking-[-0.02em] text-[#16261e]">
              {invitation ? "Activate account" : "Reset Password"}
            </h1>
            <p className="text-xs text-[#6b7d73]">{invitation ? "Choose your Book-Keeper password" : "Book-Keeper Account Recovery"}</p>
          </div>
        </div>

        {done ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#eaf7f1] text-[#07865e]">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#16261e]">Password updated</h2>
              <p className="mt-1 text-xs text-[#6b7d73]">
                Your password has been reset and all previous sessions were signed out.
              </p>
            </div>
            <Link
              href="/"
              className="inline-flex h-10 w-full items-center justify-center rounded-[10px] bg-[#07865e] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#056b4b]"
            >
              Sign in to Book-Keeper
            </Link>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {!initialToken && !fromLink && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
                  Reset Token
                </label>
                <Input
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste your 30-minute reset token"
                  required
                />
              </div>
            )}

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
                  aria-label={showPass ? "Hide password" : "Show password"}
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
              <KeyRound className="h-4 w-4" />
              {submitting ? "Updating..." : "Set New Password"}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#f5f8f6]" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
