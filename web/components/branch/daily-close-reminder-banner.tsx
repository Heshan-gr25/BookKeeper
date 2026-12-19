"use client";

import Link from "next/link";
import { needsDailyCloseReminder } from "@/features/workspace/daily-cash-summary";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useDailyCloseSummary } from "@/hooks/use-daily-close-queries";
import { getWorkspaceSettings } from "@/lib/api/workspace";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { useToast } from "@/components/ui/toast-provider";

function businessClock() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}

export function DailyCloseReminderBanner() {
  const pathname = usePathname() ?? "";
  const { accessToken, user, tenant } = useWorkspaceSession();
  const [clock, setClock] = useState(businessClock);
  const { notify, dismiss } = useToast();
  const shown = useRef(new Set<string>());
  useEffect(() => { const ids = shown.current; return () => { for (const id of ids) dismiss(id); }; }, [dismiss]);
  useEffect(() => { const timer = window.setInterval(() => setClock(businessClock()), 60_000); return () => window.clearInterval(timer); }, []);
  const eligible = Boolean(accessToken) && tenant?.type === "branch" && ["branch_admin", "cashier", "accountant"].includes(user?.role ?? "");
  const date = colomboBusinessDate();
  const settings = useQuery({ queryKey: ["workspace", "settings-reminder", tenant?.id], queryFn: accessToken ? () => getWorkspaceSettings(accessToken) : skipToken, enabled: eligible, staleTime: 300_000 });
  const summary = useDailyCloseSummary(accessToken, tenant?.id, date, eligible);
  const time = settings.data?.settings?.daily_close_reminder_time || "18:00";
  const status = summary.data?.current_close?.status;
  useEffect(() => {
    const id = `close-reminder:${user?.id}:${date}`;
    if (!eligible || pathname.startsWith("/daily-close") || status === "closed" || status === "pending_approval") { dismiss(id); return; }
    if (!summary.data || summary.isError || !settings.data || settings.isError || !needsDailyCloseReminder(status, clock, time) || shown.current.has(id)) return;
    shown.current.add(id);
    notify({ id, title: "Day-end cash count", body: `The cash drawer for ${tenant?.name} still needs a closing count.`, tone: "warning", action: <Link href="/daily-close" className="font-semibold text-[#056b4b] hover:underline">Count drawer</Link> });
  }, [eligible, pathname, status, user?.id, date, summary.data, summary.isError, settings.data, settings.isError, clock, time, tenant?.name, notify, dismiss]);
  return null;
}
