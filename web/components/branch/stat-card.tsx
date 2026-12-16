"use client";

import type { LucideIcon } from "lucide-react";

export type StatTone = "emerald" | "slate" | "amber" | "rose";

const TONE_ICON_STYLES: Record<StatTone, string> = {
  emerald: "bg-[#eaf6ef] text-[#07865e]",
  slate: "bg-[#eef3f0] text-[#3d5247]",
  amber: "bg-[#fef3c7] text-[#d97706]",
  rose: "bg-[#fdf2f4] text-[#c81e3a]",
};

const TONE_VALUE_STYLES: Record<StatTone, string> = {
  emerald: "text-[#056b4b]",
  slate: "text-[#16261e]",
  amber: "text-[#b45309]",
  rose: "text-[#a32035]",
};

interface WorkspaceStatCardProps {
  icon: LucideIcon;
  label: string;
  value: string | number;
  caption?: string;
  iconTone?: StatTone;
  valueTone?: StatTone;
  mono?: boolean;
}

export function WorkspaceStatCard({
  icon: Icon,
  label,
  value,
  caption,
  iconTone = "slate",
  valueTone = "slate",
  mono = true,
}: WorkspaceStatCardProps) {
  return (
    <div className="rounded-2xl border border-[#e5ede9] bg-white p-5 shadow-[0_1px_2px_rgba(22,38,30,0.03)] transition-colors hover:border-[#d2e0d8]">
      <div
        className={`mb-3.5 grid h-9 w-9 place-items-center rounded-xl ${TONE_ICON_STYLES[iconTone]}`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <p className="text-xs font-medium text-[#5c6f64]">{label}</p>
      <p
        className={`mt-1 text-[22px] font-bold leading-tight tracking-tight tabular-nums ${
          mono ? "font-mono" : ""
        } ${TONE_VALUE_STYLES[valueTone]}`}
      >
        {value}
      </p>
      {caption && <p className="mt-1.5 text-[11px] text-[#7c8982]">{caption}</p>}
    </div>
  );
}
