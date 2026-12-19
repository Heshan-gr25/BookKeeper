"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export interface ResponsiveModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerBadge?: ReactNode;
  maxWidthClassName?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function ResponsiveModal({
  open,
  onClose,
  title,
  subtitle,
  headerBadge,
  maxWidthClassName = "md:max-w-[540px]",
  footer,
  children,
}: ResponsiveModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!mounted || !open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4"
      role="presentation"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[#15251d]/40 backdrop-blur-[4px] transition-opacity duration-200"
      />

      {/* Dialog (desktop) / Bottom Sheet (mobile) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[20px] border border-[#e4ebe7] bg-white shadow-[0_-12px_40px_rgba(17,34,26,0.16)] md:max-h-[88dvh] md:rounded-[18px] md:shadow-[0_24px_64px_rgba(17,34,26,0.18)] ${maxWidthClassName}`}
      >
        {/* Mobile drag handle */}
        <div className="flex justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[#d7e2dc]" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#e8efeb] px-5 py-3.5 md:px-6 md:py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[16px] font-bold tracking-[-0.02em] text-[#16261e] md:text-[17px]">
                {title}
              </h2>
              {headerBadge}
            </div>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#6b7d73]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[#e4ebe7] bg-white text-[#5c6f64] transition-[background-color,color,transform] duration-150 hover:bg-[#f5f8f6] hover:text-[#16261e] active:scale-[0.95] md:h-8 md:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 md:px-6 md:py-5">
          {children}
        </div>

        {/* Optional Sticky Footer */}
        {footer && (
          <div className="border-t border-[#e8efeb] bg-[#fafcfb] px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] md:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
