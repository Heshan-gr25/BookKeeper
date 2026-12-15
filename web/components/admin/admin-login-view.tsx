"use client";

import { BookOpen, LockKeyhole, Mail, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui/primitives";

interface AdminLoginViewProps {
  onLogin: (email: string, password: string) => Promise<void>;
  authError: string;
}

export function AdminLoginView({ onLogin, authError }: AdminLoginViewProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    try {
      await onLogin(email.trim(), password);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f5f8f6] px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="grid h-10 w-10 place-items-center rounded-[12px] bg-[#07865e] text-white shadow-[0_6px_16px_rgba(7,134,94,0.24)]">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[17px] font-bold tracking-[-0.03em] text-[#16261e]">
              Book-Keeper
            </p>
            <p className="text-[11px] font-medium tracking-[0.08em] text-[#6b7d73] uppercase">
              Platform Backoffice
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-[#e4ebe7] bg-white p-6 shadow-[0_1px_2px_rgba(22,38,30,0.03),0_10px_30px_rgba(22,38,30,0.05)]">
          <span className="text-[11px] font-semibold tracking-[0.1em] text-[#07865e] uppercase">
            Product Owner access
          </span>
          <h1 className="mt-2 text-[24px] font-bold tracking-[-0.03em] text-[#16261e]">
            Sign in to the backoffice
          </h1>
          <p className="mt-1 text-[13px] text-[#6b7d73]">
            Platform-level controls for firms, subscriptions, users and audit history.
          </p>

          <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="admin-email"
                className="mb-1.5 block text-xs font-semibold text-[#2b3d33]"
              >
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
                <Input
                  id="admin-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="owner@bookkeeper.lk"
                  autoComplete="email"
                  className="pl-9"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-xs font-semibold text-[#2b3d33]"
              >
                Password
              </label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
                <Input
                  id="admin-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="pl-9"
                  required
                />
              </div>
            </div>

            {authError && (
              <p className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#b91c1c]">
                {authError}
              </p>
            )}

            <Button
              type="submit"
              variant="primary"
              className="h-10 w-full"
              disabled={submitting}
            >
              {submitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>

          <p className="mt-4 flex items-center gap-1.5 text-[11.5px] text-[#6b7d73]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#07865e]" />
            Restricted to Product Owner accounts.
          </p>
        </div>

        <p className="mt-5 text-center text-[11.5px] text-[#829089]">
          © 2026 Book-Keeper · Secure finance, in good order
        </p>
      </div>
    </div>
  );
}
