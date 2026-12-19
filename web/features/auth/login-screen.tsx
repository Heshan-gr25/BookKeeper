"use client";

import {
  Building2,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  ShieldCheck,
} from "lucide-react";
import Image from "next/image";
import { type FormEvent, useState } from "react";
import { loginWithPassword, logoutSession, requestPasswordReset } from "@/lib/api/auth";
import { saveStoredTokens } from "@/lib/api/tokens";
import type { AuthTokensResponse } from "@/lib/api/types";

export function LoginScreen({
  onAuthenticated,
}: {
  onAuthenticated: (resp: AuthTokensResponse) => void;
}) {
  const [mode, setMode] = useState<"login" | "reset">("login");
  const [tenantDomain, setTenantDomain] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState("");
  const [resetMessage, setResetMessage] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    if (!tenantDomain.trim()) {
      setAuthError("Enter your firm domain (e.g. acme).");
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setAuthError("Enter a valid email address.");
      return;
    }
    if (!password) {
      setAuthError("Enter your password.");
      return;
    }
    setSubmitting(true);
    try {
      const resp = await loginWithPassword(tenantDomain.trim().toLowerCase(), email.trim(), password);
      if (resp.user.role === "product_owner") {
        await logoutSession("workspace");
        setAuthError("Product Owner accounts must sign in at the /admin backoffice.");
        return;
      }
      saveStoredTokens(resp.access_token);
      onAuthenticated(resp);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign in failed. Verify the Go API is running.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    setResetMessage("");
    setResetToken("");
    if (!tenantDomain.trim() || !email.trim()) {
      setAuthError("Enter your firm domain and email address.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await requestPasswordReset(tenantDomain.trim().toLowerCase(), email.trim());
      setResetMessage(res.message);
      setResetToken(res.delivery === "manual" && res.token ? res.token : "");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not request password reset.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page auth-login">
      <aside className="auth-story">
        <div className="auth-brand-lockup">
          <Image
            className="auth-logo"
            src="/brand/logo-white.png"
            alt="Book-Keeper — Finance, in good order"
            width={2172}
            height={724}
            preload
            unoptimized
          />
        </div>
        <div className="auth-story-content">
          <h1>
            One clear view.
            <br />
            Every role in <span className="auth-highlight">sync.</span>
          </h1>
          <span className="auth-story-accent" aria-hidden="true" />
          <p>
            Keep your firm&apos;s day-to-day finances in order, from the first customer
            invoice to the month-end close.
          </p>
        </div>
        <div className="auth-story-footer">
          <span><ShieldCheck size={15} /> Tenant-scoped workspaces</span>
          <span>Designed for Sri Lankan businesses</span>
        </div>
        <div className="auth-orbit auth-orbit-one" />
        <div className="auth-orbit auth-orbit-two" />
      </aside>

      <main className="auth-main">
        <section className="auth-card" aria-labelledby="login-title">
          <div className="auth-heading">
            <span className="auth-kicker">
              {mode === "reset" ? "ACCOUNT RECOVERY" : "FIRM WORKSPACE"}
            </span>
            <h2 id="login-title">
              {mode === "reset" ? "Reset your password" : "Welcome back"}
            </h2>
            <p>
              {mode === "reset"
                ? "Enter your firm domain and registered email to request a reset token."
                : "Sign in to your Book-Keeper account to continue."}
            </p>
          </div>

          {mode === "reset" && (
            <form className="auth-form" onSubmit={(e) => { void submitReset(e); }}>
              <label className="auth-field">
                <span>Firm domain</span>
                <span className="auth-input-wrap">
                  <Building2 size={17} aria-hidden="true" />
                  <input type="text" value={tenantDomain} onChange={(e) => setTenantDomain(e.target.value)} placeholder="acme" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Email address</span>
                <span className="auth-input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.lk" autoComplete="email" required />
                </span>
              </label>
              {authError && <p className="form-error" role="alert">{authError}</p>}
              {resetMessage && <p className="auth-api-note" role="status">{resetMessage}</p>}
              {resetToken && (
                <p className="auth-api-note" role="status">
                  Email delivery is unavailable here, so use this one-time link:{" "}
                  <a href={`/reset-password#token=${encodeURIComponent(resetToken)}`}>set a new password</a>
                </p>
              )}
              <button type="submit" className="button button-primary auth-signin" disabled={submitting}>
                {submitting ? "Requesting..." : "Request reset"}
              </button>
              <button type="button" className="button button-secondary auth-signin" onClick={() => { setMode("login"); setAuthError(""); setResetMessage(""); setResetToken(""); }}>
                Back to sign in
              </button>
            </form>
          )}

          {mode === "login" && (
            <form className="auth-form" onSubmit={(e) => { void submitLogin(e); }}>
              <label className="auth-field">
                <span>Firm domain</span>
                <span className="auth-input-wrap">
                  <Building2 size={17} aria-hidden="true" />
                  <input type="text" value={tenantDomain} onChange={(e) => setTenantDomain(e.target.value)} placeholder="acme" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Email address</span>
                <span className="auth-input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@acme.lk" autoComplete="email" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Password</span>
                <span className="auth-input-wrap">
                  <LockKeyhole size={17} aria-hidden="true" />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="auth-password-toggle"
                    onClick={() => setShowPassword((previous) => !previous)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </span>
              </label>
              <div className="auth-form-meta">
                <span><ShieldCheck size={14} /> Encrypted & private sign-in</span>
                <button type="button" onClick={() => { setMode("reset"); setAuthError(""); }}>Forgot password?</button>
              </div>
              {authError && <p className="form-error" role="alert">{authError}</p>}
              <button type="submit" className="button button-primary auth-signin" disabled={submitting}>
                {submitting ? "Signing in..." : "Sign in"}
              </button>
              <p className="auth-api-note">Need a firm workspace? Contact your Book-Keeper administrator.</p>
            </form>
          )}
        </section>
        <footer className="auth-main-footer">© 2026 Book-Keeper <span>•</span> Secure finance, in good order</footer>
      </main>
    </div>
  );
}
