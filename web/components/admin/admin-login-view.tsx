"use client";

import { ArrowRight, BookOpen, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { adminLoginSchema, type AdminLoginFormValues } from "@/lib/validation/schemas";
import { Button } from "@/components/ui/primitives";

interface AdminLoginViewProps {
  onLogin: (email: string, password: string, totpCode?: string) => Promise<void>;
  authError: string;
}

export function AdminLoginView({ onLogin, authError }: AdminLoginViewProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const mfaRequired = authError.toLowerCase().includes("two-factor");
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AdminLoginFormValues>({
    defaultValues: { email: "", password: "" },
  });

  async function onSubmit(values: AdminLoginFormValues) {
    const parsed = adminLoginSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof AdminLoginFormValues | undefined;
        if (field) setError(field, { message: issue.message });
      }
      return;
    }
    await onLogin(parsed.data.email, parsed.data.password, totpCode.trim() || undefined);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f5f8f6] px-4 py-10">
      <div className="w-full max-w-[420px] rounded-2xl border border-[#e4ebe7] bg-white p-7 shadow-[0_8px_28px_rgba(17,34,26,0.06)]">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#07865e] text-white shadow-[0_6px_14px_rgba(7,134,94,0.25)]">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <p className="text-base font-bold tracking-[-0.02em] text-[#16261e]">Book-Keeper</p>
            <p className="text-xs text-[#6b7d73]">Product Owner Backoffice</p>
          </div>
        </div>

        <h1 className="text-xl font-bold tracking-[-0.02em] text-[#16261e]">Sign in to platform admin</h1>
        <p className="mt-1 text-[13px] text-[#6b7d73]">
          Manage onboarded Sri Lankan firms, subscriptions, and compliance logs.
        </p>

        {authError && (
          <div className="mt-4 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs font-medium text-[#b91c1c]">
            {authError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="admin-email" className="mb-1.5 block text-xs font-semibold text-[#16261e]">
              Email address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
              <input
                id="admin-email"
                type="email"
                autoComplete="email"
                placeholder="owner@bookkeeper.lk"
                className="h-10 w-full rounded-[10px] border border-[#dce5e0] bg-[#fbfcfb] pr-3 pl-9 text-[13.5px] text-[#16261e] focus:border-[#07865e] focus:outline-none"
                {...register("email")}
              />
            </div>
            {errors.email && <p className="mt-1 text-xs text-[#b91c1c]">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="admin-password" className="mb-1.5 block text-xs font-semibold text-[#16261e]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
              <input
                id="admin-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter password"
                className="h-10 w-full rounded-[10px] border border-[#dce5e0] bg-[#fbfcfb] pr-10 pl-9 text-[13.5px] text-[#16261e] focus:border-[#07865e] focus:outline-none"
                {...register("password")}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#6b7d73] hover:text-[#16261e]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && <p className="mt-1 text-xs text-[#b91c1c]">{errors.password.message}</p>}
          </div>

          {(mfaRequired || totpCode.length > 0) && (
            <div>
              <label htmlFor="admin-totp" className="mb-1.5 block text-xs font-semibold text-[#16261e]">
                Authenticator 6-Digit Code
              </label>
              <input
                id="admin-totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="h-10 w-full rounded-[10px] border border-[#07865e] bg-[#fbfcfb] px-3 text-center font-mono text-base tracking-[0.3em] text-[#16261e] focus:outline-none"
                autoFocus
              />
            </div>
          )}

          <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Signing in..." : "Sign in to backoffice"}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      </div>
    </div>
  );
}
