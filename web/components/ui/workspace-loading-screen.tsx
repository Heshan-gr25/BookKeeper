"use client";

import { BookOpen } from "lucide-react";

interface WorkspaceLoadingScreenProps {
  label?: string;
  subtitle?: string;
}

export function WorkspaceLoadingScreen({
  label = "Preparing your workspace",
  subtitle = "Verifying session & loading branch ledger...",
}: WorkspaceLoadingScreenProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#f5f8f6] px-6 text-[#16261e]"
    >
      <style>{`
        @keyframes bk-loading-slide {
          0% { transform: translateX(-100%); }
          50% { transform: translateX(65%); }
          100% { transform: translateX(220%); }
        }
        @keyframes bk-loading-ring {
          0% { transform: scale(0.95); opacity: 0.45; }
          70% { transform: scale(1.22); opacity: 0; }
          100% { transform: scale(1.22); opacity: 0; }
        }
      `}</style>

      {/* Subtle ambient emerald glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(7,134,94,0.10)_0%,rgba(7,134,94,0)_70%)]"
      />

      <div className="relative z-10 flex w-full max-w-[340px] flex-col items-center rounded-2xl border border-[#e3ebe6] bg-white/95 px-8 py-9 text-center shadow-[0_12px_36px_rgba(22,38,30,0.06)] backdrop-blur-sm">
        {/* Brand mark with smooth expanding pulse ring */}
        <div className="relative mb-5 flex h-14 w-14 items-center justify-center">
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-[16px] bg-[#07865e]/25"
            style={{ animation: "bk-loading-ring 1.8s cubic-bezier(0.22, 1, 0.36, 1) infinite" }}
          />
          <div className="relative grid h-14 w-14 place-items-center rounded-[16px] bg-gradient-to-br from-[#0a9b6d] to-[#06714f] text-white shadow-[0_8px_20px_rgba(7,134,94,0.28)]">
            <BookOpen size={24} strokeWidth={2.3} />
          </div>
        </div>

        {/* Brand wordmark */}
        <div className="mb-5">
          <p className="text-[19px] font-bold tracking-[-0.03em] text-[#16261e]">
            bookkeeper
          </p>
          <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6b7d73]">
            Finance, in good order
          </p>
        </div>

        {/* Smooth sliding indeterminate progress bar */}
        <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-[#e8f0ec]">
          <div
            className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#07865e]/20 via-[#07865e] to-[#0a9b6d]"
            style={{ animation: "bk-loading-slide 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite" }}
          />
        </div>

        {/* Status copy */}
        <p className="text-[13.5px] font-semibold text-[#1b2b25]">{label}</p>
        <p className="mt-1 text-[12px] text-[#6b7d73]">{subtitle}</p>
      </div>
    </div>
  );
}
