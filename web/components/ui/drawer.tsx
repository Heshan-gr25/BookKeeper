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

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex justify-end overflow-hidden transition-[visibility] ${
        open
          ? "visible pointer-events-auto duration-0"
          : "invisible pointer-events-none delay-200 duration-0"
      }`}
      aria-hidden={!open}
    >
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-[#15251d]/35 backdrop-blur-[4px] transition-opacity duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 flex h-full w-full max-w-[520px] flex-col border-l border-[#e4ebe7] bg-white/98 shadow-[-16px_0_48px_rgba(17,34,26,0.14)] backdrop-blur-md transition-transform duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-opacity ${
          open
            ? "translate-x-0 opacity-100"
            : "translate-x-full opacity-0 motion-reduce:translate-x-0"
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e8efeb] px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[17px] font-bold tracking-[-0.02em] text-[#16261e]">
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
            aria-label="Close drawer"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#e4ebe7] bg-white text-[#5c6f64] transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#f5f8f6] hover:text-[#16261e] active:scale-[0.95]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </div>,
    document.body
  );
}
