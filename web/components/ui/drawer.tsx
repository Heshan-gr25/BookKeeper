"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerBadge?: ReactNode;
  children: ReactNode;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  headerBadge,
  children,
}: DrawerProps) {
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

  if (!mounted) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden p-4 transition-[visibility] ${
        open
          ? "visible pointer-events-auto duration-0"
          : "invisible pointer-events-none delay-200 duration-0"
      }`}
      aria-hidden={!open}
    >
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-[#15251d]/40 backdrop-blur-[3px] transition-opacity duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#e3ece7] bg-white shadow-[0_24px_64px_rgba(17,34,26,0.18)] transition-all duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-opacity ${
          open
            ? "scale-100 opacity-100 translate-y-0"
            : "scale-[0.97] opacity-0 translate-y-2 motion-reduce:scale-100 motion-reduce:translate-y-0"
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#eef3f0] px-5 py-4 md:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[16px] font-bold tracking-[-0.02em] text-[#16261e] md:text-[17px]">
                {title}
              </h2>
              {headerBadge}
            </div>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-[#6b7d73]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#e4ebe7] bg-white text-[#5c6f64] transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#f5f8f6] hover:text-[#16261e] active:scale-[0.95]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 md:px-6">{children}</div>
      </div>
    </div>,
    document.body
  );
}
