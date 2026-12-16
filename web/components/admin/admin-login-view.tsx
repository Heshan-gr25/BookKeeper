"use client";

import Image from "next/image";
import Link from "next/link";
import {
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { adminLoginSchema, type AdminLoginFormValues } from "@/lib/validation/schemas";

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
    <div className="auth-page auth-login">
      <aside className="auth-story">
        <div className="auth-brand-lockup">
          <Image
            className="auth-logo"
            src="/brand/logo.png"
            alt="Book-Keeper — Finance, in good order"
            width={2172}
            height={724}
            preload
            unoptimized
          />
        </div>

        <div className="auth-story-content">
          <h1>
            Platform control.
            <br />
            Every firm in <span className="auth-highlight">sight.</span>
          </h1>
          <span className="auth-story-accent" aria-hidden="true" />
          <p>
            Onboard Sri Lankan accounting firms, verify subscription payments, and monitor
            platform-wide security and compliance logs.
          </p>
        </div>

        <div className="auth-story-footer">
          <span>
            <ShieldCheck size={15} /> Isolated admin session
          </span>
          <span>Designed for Sri Lankan businesses</span>
        </div>
        <div className="auth-orbit auth-orbit-one" />
        <div className="auth-orbit auth-orbit-two" />
      </aside>

      <main className="auth-main">
        <section className="auth-card" aria-labelledby="admin-login-title">
          <div className="auth-heading">
            <span className="auth-kicker">BOOK-KEEPER BACKOFFICE</span>
            <h2 id="admin-login-title">Sign in to platform admin</h2>
            <p>
              Manage onboarded Sri Lankan firms, subscriptions, and compliance logs with your
              Product Owner account.
            </p>
          </div>

          <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>
            <label className="auth-field" htmlFor="admin-email">
              <span>Email address</span>
              <span className="auth-input-wrap">
                <Mail size={17} aria-hidden="true" />
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="email"
                  placeholder="owner@bookkeeper.lk"
                  {...register("email")}
                />
              </span>
              {errors.email && (
                <span className="text-xs font-medium text-[#b91c1c]">{errors.email.message}</span>
              )}
            </label>

            <label className="auth-field" htmlFor="admin-password">
              <span>Password</span>
              <span className="auth-input-wrap">
                <LockKeyhole size={17} aria-hidden="true" />
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  {...register("password")}
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </span>
              {errors.password && (
                <span className="text-xs font-medium text-[#b91c1c]">
                  {errors.password.message}
                </span>
              )}
            </label>

            {(mfaRequired || totpCode.length > 0) && (
              <label className="auth-field" htmlFor="admin-totp">
                <span>Authenticator 6-Digit Code</span>
                <span className="auth-input-wrap" style={{ borderColor: "#07865e" }}>
                  <KeyRound size={17} aria-hidden="true" />
                  <input
                    id="admin-totp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className="text-center font-mono tracking-[0.3em]"
                    autoFocus
                  />
                </span>
              </label>
            )}

            <div className="auth-form-meta">
              <span>
                <ShieldCheck size={14} /> Encrypted &amp; MFA-protected sign-in
              </span>
              <Link
                href="/"
                className="text-[10px] text-[#718078] underline underline-offset-2 hover:text-[#16261e]"
              >
                Return to workspace
              </Link>
            </div>

            {authError && (
              <p className="form-error" role="alert">
                {authError}
              </p>
            )}

            <button
              type="submit"
              className="button button-primary auth-signin"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Signing in..." : "Sign in to backoffice"}
            </button>

            <p className="auth-api-note">
              Restricted to Product Owner accounts on the platform tenant.
            </p>
          </form>
        </section>

        <footer className="auth-main-footer">
          © 2026 Book-Keeper <span>•</span> Platform administration
        </footer>
      </main>
    </div>
  );
}
