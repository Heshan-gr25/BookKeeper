"use client";

import Link from "next/link";
import {
  BookOpen,
  Building2,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  ScrollText,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { adminLoginSchema, type AdminLoginFormValues } from "@/lib/validation/schemas";

interface AdminLoginViewProps {
  onLogin: (email: string, password: string, totpCode?: string) => Promise<void>;
  authError: string;
}

const BACKOFFICE_ICONS = [
  { key: "firms", title: "Firms", Icon: Building2 },
  { key: "subscriptions", title: "Subscriptions", Icon: CreditCard },
  { key: "audit", title: "Audit logs", Icon: ScrollText },
  { key: "security", title: "Security", Icon: ShieldCheck },
];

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
    <div className="auth-page">
      <aside className="auth-story">
        <div className="auth-brand-lockup">
          <span className="brand-mark">
            <BookOpen size={19} strokeWidth={2.5} />
          </span>
          <span className="brand-name">
            <strong>bookkeeper</strong>
            <small>PLATFORM BACKOFFICE</small>
          </span>
        </div>

        <div className="auth-story-content">
          <span className="auth-kicker">
            <span className="live-dot" /> PRODUCT OWNER BACKOFFICE
          </span>
          <h1>
            Platform control.
            <br />
            Every firm in sight.
          </h1>
          <p>
            Onboard Sri Lankan accounting firms, verify subscription payments, and monitor
            platform-wide security and compliance logs.
          </p>
          <div className="auth-story-card">
            <div className="auth-story-card-top">
              <span className="auth-story-icon">
                <ShieldCheck size={18} />
              </span>
              <span>
                <strong>Centralized governance</strong>
                <small>
                  Manage multi-tenant workspaces, billing approvals, and audit trails from one
                  console.
                </small>
              </span>
            </div>
            <div className="auth-role-stack" aria-hidden="true">
              {BACKOFFICE_ICONS.map(({ key, title, Icon }) => (
                <span key={key} title={title}>
                  <Icon size={14} />
                </span>
              ))}
              <small>Product Owner only · Full audit trail</small>
            </div>
          </div>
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
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                  style={{
                    background: "transparent",
                    border: 0,
                    padding: 4,
                    cursor: "pointer",
                    display: "inline-flex",
                    color: "inherit",
                    opacity: 0.7,
                  }}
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
