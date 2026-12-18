"use client";

import Link from "next/link";
import { useAnnouncements } from "@/hooks/use-announcement-queries";
import { AnnouncementActions } from "@/components/communications/announcement-actions";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/lib/api/notifications";
import { getCurrentAccessToken } from "@/lib/api/tokens";

interface NotificationBellProps {
  accessToken: string;
  userId: string;
  authScope?: "workspace" | "admin";
}

function severityDot(severity: string) {
  switch (severity) {
    case "success":
      return "bg-[#07865e]";
    case "warning":
      return "bg-[#d97706]";
    case "critical":
      return "bg-[#dc2626]";
    default:
      return "bg-[#2563eb]";
  }
}

function relativeTime(iso: string) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function NotificationBell({
  accessToken,
  userId,
  authScope = "workspace",
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();

  const identity = userId;
  const announcements = useAnnouncements(accessToken, authScope, identity);
  const queryKey = ["notifications", authScope, identity];

  const { data } = useQuery({
    queryKey,
    queryFn: () => listNotifications(getCurrentAccessToken(authScope, accessToken), authScope),
    enabled: Boolean(accessToken),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(accessToken, id, authScope),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey }),
  });

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(accessToken, authScope),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey }),
  });

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleOutside);
      return () => document.removeEventListener("mousedown", handleOutside);
    }
  }, [open]);

  const items: NotificationItem[] = data?.notifications ?? [];
  const unreadCount = data?.unread_count ?? 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[#e4ece7] bg-white text-[#35463b] transition-colors hover:border-[#07865e] hover:bg-[#f5f8f6] hover:text-[#07865e]"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#dc2626] px-1 text-[10px] font-bold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-80 overflow-hidden rounded-2xl border border-[#dce6e0] bg-white shadow-xl sm:w-96">
          <div className="flex items-center justify-between border-b border-[#ebf1ed] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#16261e]">Notifications</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#effaf4] px-2 py-0.5 text-[10px] font-bold text-[#056b4b]">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markAllMutation.isPending}
                onClick={() => markAllMutation.mutate()}
                className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent text-[11px] font-semibold text-[#07865e] hover:text-[#056b4b]"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-[#f1f5f3]">
            {(announcements.query.data?.pinned ?? []).map((item) => <div key={`pinned-${item.id}`} className="space-y-2 bg-[#f8fbf9] px-4 py-3"><details><summary className="cursor-pointer text-xs font-semibold text-[#16261e]">{item.title}{item.require_ack && <span className="ml-2 text-[10px] text-amber-800">Acknowledgment needed</span>}</summary><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-[#61756a]">{item.body}</p></details><div className="flex flex-wrap gap-3 text-xs"><AnnouncementActions item={item} token={accessToken} identity={identity} scope={authScope} /></div></div>)}
            {items.length === 0 && !announcements.query.data?.pinned.length ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto h-6 w-6 text-[#9aa8a0]" />
                <p className="mt-2 text-xs font-semibold text-[#16261e]">All caught up</p>
                <p className="mt-0.5 text-[11px] text-[#6b7d73]">
                  Reminders, approvals, and billing updates will appear here.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const content = (
                  <div
                    className={`flex items-start gap-3 px-4 py-3 transition-colors hover:bg-[#f8fbf9] ${
                      item.is_read ? "opacity-75" : "bg-[#f4fbf7]/60"
                    }`}
                    onClick={() => {
                      if (!item.is_read) markReadMutation.mutate(item.id);
                      setOpen(false);
                    }}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        item.is_read ? "bg-[#cfdcd5]" : severityDot(item.severity)
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-[#16261e]">
                          {item.title}
                        </span>
                        <span className="shrink-0 text-[10px] text-[#829089]">
                          {relativeTime(item.created_at)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] text-[#53645b]">
                        {item.body}
                      </p>
                    </div>
                  </div>
                );

                return item.link_url ? (
                  <Link key={item.id} href={item.link_url} className="block no-underline">
                    {content}
                  </Link>
                ) : (
                  <div key={item.id} className="cursor-pointer">
                    {content}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
