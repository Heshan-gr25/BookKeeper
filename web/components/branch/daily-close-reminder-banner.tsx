"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Clock, X } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { getDailyCloseSummary, getWorkspaceSettings } from "@/lib/api/workspace";

function currentLocalHHMM(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, "0");
  const m = String(now.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

export function DailyCloseReminderBanner() {
  const pathname = usePathname() ?? "";
  const { accessToken, user, tenant } = useWorkspaceSession();
  const [dismissed, setDismissed] = useState(false);
  const [nowHHMM, setNowHHMM] = useState(currentLocalHHMM);

  // Refresh local clock every minute so the banner appears right on time.
  useEffect(() => {
    const id = window.setInterval(() => setNowHHMM(currentLocalHHMM()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const isEligible =
    Boolean(accessToken) &&
    tenant?.type === "branch" &&
    (user?.role === "branch_admin" || user?.role === "cashier" || user?.role === "accountant") &&
    !pathname.startsWith("/daily-close");

  const settingsQuery = useQuery({
    queryKey: ["workspace-settings-reminder", tenant?.id],
    queryFn: () => getWorkspaceSettings(accessToken!),
    enabled: isEligible,
    staleTime: 5 * 60_000,
  });

  const closeQuery = useQuery({
    queryKey: ["daily-close-reminder-status", tenant?.id],
    queryFn: () => getDailyCloseSummary(accessToken!),
    enabled: isEligible,
    staleTime: 5 * 60_000,
  });

  if (!isEligible || dismissed) return null;

  const reminderTime = settingsQuery.data?.settings?.daily_close_reminder_time || "18:00";
  const isPastReminder = nowHHMM >= reminderTime;
  const closeStatus = closeQuery.data?.current_close?.status ?? "";
  const isAlreadySubmitted = closeStatus === "submitted" || closeStatus === "approved";

  if (!isPastReminder || isAlreadySubmitted || closeQuery.isLoading) {
    return null;
  }

  return (
    <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-4 py-2.5 text-xs text-[#92400e] md:mx-7">
      <div className="flex items-center gap-2.5">
        <Clock className="h-4 w-4 shrink-0 text-[#d97706]" />
        <span>
          <strong className="font-bold">Day-End Cash Close Reminder ({reminderTime}):</strong>{" "}
          Today&apos;s cash drawer close for <strong>{tenant?.name}</strong> has not been submitted yet.
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Link
          href="/daily-close"
          className="inline-flex items-center gap-1 rounded-lg bg-[#07865e] px-3 py-1.5 text-[11px] font-semibold text-white no-underline transition-colors hover:bg-[#056b4b]"
        >
          Complete Day-End Close
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss reminder"
          className="cursor-pointer rounded-md border-0 bg-transparent p-1 text-[#92400e] hover:bg-[#fef3c7]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
