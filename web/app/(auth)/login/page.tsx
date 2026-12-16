"use client";

import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, Building2, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { loginWithPassword, logoutSession, requestPasswordReset } from "@/lib/api/auth";
import { saveStoredTokens } from "@/lib/api/tokens";
import { loginSchema, type LoginFormValues } from "@/lib/validation/schemas";
import { Button } from "@/components/ui/primitives";

export default function WorkspaceLoginPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState("");

  const {
    getValues,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    defaultValues: { tenantDomain: "", email: "", password: "" },
  });

  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  async function requestReset() {
    const { tenantDomain, email } = getValues();
    setAuthError("");
    setNotice("");
    if (!tenantDomain.trim() || !email.includes("@")) {
      setAuthError("Enter your company domain and email address first.");
      return;
    }
    setSending(true);
    try {
      const result = await requestPasswordReset(tenantDomain.trim(), email.trim());
      setNotice(result.message);
    } catch {
      setAuthError("Could not request a reset. Please try again.");
    } finally {
      setSending(false);
    }
  }

  async function onSubmit(values: LoginFormValues) {
    setAuthError("");
    const parsed = loginSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof LoginFormValues | undefined;
        if (field) setError(field, { message: issue.message });
      }
      return;
    }

    try {
      const resp = await loginWithPassword(
        parsed.data.tenantDomain.toLowerCase(),
        parsed.data.email,
        parsed.data.password
      );
      if (resp.user.role === "product_owner") {
        await logoutSession("workspace");
        setAuthError("Product Owner accounts must sign in at the /admin backoffice.");
        return;
      }
      saveStoredTokens(resp.access_token);
      router.push("/");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Unable to sign in.");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f5f8f6] px-4 py-10">
      <div className="w-full max-w-[430px] rounded-2xl border border-[#e4ebe7] bg-white p-7 shadow-[0_8px_28px_rgba(17,34,26,0.06)]">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#07865e] text-white shadow-[0_6px_14px_rgba(7,134,94,0.25)]">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <p className="text-base font-bold tracking-[-0.02em] text-[#16261e]">Book-Keeper</p>
            <p className="text-xs text-[#6b7d73]">Multi-Tenant Accounting Workspace</p>
          </div>
        </div>

        <h1 className="text-xl font-bold tracking-[-0.02em] text-[#16261e]">Sign in to your workspace</h1>
        <p className="mt-1 text-[13px] text-[#6b7d73]">
          Enter your firm domain and account credentials to continue.
        </p>

        {authError && (
          <div className="mt-4 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs font-medium text-[#b91c1c]">
            {authError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="tenant-domain" className="mb-1.5 block text-xs font-semibold text-[#16261e]">
              Workspace domain
            </label>
            <div className="relative">
              <Building2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
              <input
                id="tenant-domain"
                type="text"
                placeholder="serendib-accounting"
                className="h-10 w-full rounded-[10px] border border-[#dce5e0] bg-[#fbfcfb] pr-3 pl-9 text-[13.5px] text-[#16261e] focus:border-[#07865e] focus:outline-none"
                {...register("tenantDomain")}
              />
            </div>
            {errors.tenantDomain && (
              <p className="mt-1 text-xs text-[#b91c1c]">{errors.tenantDomain.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-xs font-semibold text-[#16261e]">
              Email address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="accountant@firm.lk"
                className="h-10 w-full rounded-[10px] border border-[#dce5e0] bg-[#fbfcfb] pr-3 pl-9 text-[13.5px] text-[#16261e] focus:border-[#07865e] focus:outline-none"
                {...register("email")}
              />
            </div>
            {errors.email && <p className="mt-1 text-xs text-[#b91c1c]">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-xs font-semibold text-[#16261e]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
              <input
                id="login-password"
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

          <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Signing in..." : "Sign in"}
            <ArrowRight className="h-4 w-4" />
          </Button>
          <button type="button" className="w-full text-sm font-semibold text-[#07865e]" disabled={sending || isSubmitting} onClick={requestReset}>
            {sending ? "Requesting link…" : "Forgot password?"}
          </button>
          {notice && <p role="status" className="text-sm text-[#16261e]">{notice}</p>}
        </form>
      </div>
    </div>
  );
}
