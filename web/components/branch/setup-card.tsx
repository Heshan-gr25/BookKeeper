"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Button, Card } from "@/components/ui/primitives";

export function SetupRequiredCard({
  icon: Icon,
  title,
  description,
  primaryHref,
  primaryLabel,
  secondaryLabel,
  onSecondary,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  primaryHref: string;
  primaryLabel: string;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  return (
    <div className="flex min-h-[calc(100vh-260px)] items-center justify-center">
      <Card
        role="status"
        className="mx-auto flex w-full max-w-lg flex-col items-center px-8 py-12 text-center shadow-[0_8px_24px_rgba(22,38,30,0.05)]"
      >
        <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-[#eaf6ef] text-[#07865e]">
          <Icon className="h-6 w-6" />
        </div>
        <h2 className="text-base font-bold text-[#16261e]">{title}</h2>
        <p className="mt-1.5 max-w-sm text-xs leading-5 text-[#6b7d73]">{description}</p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href={primaryHref}
            className="inline-flex min-h-10 items-center rounded-xl bg-[#07865e] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#056b4b]"
          >
            {primaryLabel}
          </Link>
          {secondaryLabel && onSecondary && (
            <Button className="min-h-10" onClick={onSecondary}>
              {secondaryLabel}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
