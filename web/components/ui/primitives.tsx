"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export function Card({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx(
        "rounded-md border border-[#e4ebe7] bg-white p-5 shadow-[0_1px_3px_rgba(22,38,30,0.035)] transition-[border-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
        className
      )}
      {...props}
    />
  );
}

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md";
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-[#07865e] text-white hover:bg-[#056b4b] border border-transparent shadow-xs",
  secondary: "bg-white text-[#1b2b25] hover:bg-[#f5f8f6] border border-[#dce5e0]",
  ghost: "bg-transparent text-[#1b2b25] hover:bg-[#f0f5f2] border border-transparent",
  danger: "bg-[#fef2f2] text-[#b91c1c] hover:bg-[#fee2e2] border border-[#fecaca]",
};

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100",
        size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-[13.5px]",
        BUTTON_VARIANTS[variant],
        className
      )}
      {...props}
    />
  );
}

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cx(
        "h-10 w-full rounded-md border border-[#dce5e0] bg-[#fbfcfb] px-3 text-[13.5px] text-[#16261e] placeholder:text-[#829089] transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-[#c8d8ce] focus:border-[#07865e] focus:bg-white focus:shadow-[0_0_0_3px_rgba(7,134,94,0.12)] focus:outline-none",
        className
      )}
      {...props}
    />
  );
}

export function StatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const normalized = status.toLowerCase();
  let tone = "bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]";
  if (
    normalized === "active" ||
    normalized === "healthy" ||
    normalized === "success" ||
    normalized === "ok" ||
    normalized === "posted" ||
    normalized === "paid" ||
    normalized === "verified" ||
    normalized === "approved"
  ) {
    tone = "bg-[#eaf7f1] text-[#0b6e4f] border-[#ccebd9]";
  } else if (
    normalized === "past_due" ||
    normalized === "pending" ||
    normalized === "pending_approval" ||
    normalized === "warning" ||
    normalized === "draft" ||
    normalized === "partial" ||
    normalized === "sent"
  ) {
    tone = "bg-[#fffbeb] text-[#b45309] border-[#fde68a]";
  }

  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold capitalize",
        tone,
        className
      )}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  kicker = "WORKSPACE",
  actions,
  backHref,
  backLabel = "Back",
}: {
  title: string;
  subtitle?: string;
  kicker?: string | null;
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {kicker && (
          <div className="mb-1.5 inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#5c6f64]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#07865e]" aria-hidden="true" />
            {kicker}
          </div>
        )}
        <div className="flex items-center gap-2.5">
          {backHref && (
            <Link
              href={backHref}
              aria-label={backLabel}
              title={backLabel}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#dce5e0] bg-white text-[#4a5c53] shadow-[0_1px_2px_rgba(22,38,30,0.04)] transition-[background-color,border-color,color,transform] duration-150 hover:border-[#c3d3ca] hover:bg-[#f5f8f6] hover:text-[#16261e] active:scale-[0.96]"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
          )}
          <h1 className="text-[24px] font-bold leading-[1.15] tracking-[-0.03em] text-[#16261e] md:text-[26px]">
            {title}
          </h1>
        </div>
        {subtitle && <p className="mt-1 text-[13.5px] leading-relaxed text-[#6b7d73]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-[#dce5e0] bg-[#fbfcfb] px-6 py-10 text-center">
      <p className="text-sm font-semibold text-[#16261e]">{title}</p>
      {description && <p className="mt-1 max-w-md text-xs text-[#6b7d73]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadError({ resource, retry }: { resource: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
      Could not load {resource}.
      <Button variant="secondary" size="sm" onClick={retry}>Retry</Button>
    </div>
  );
}
