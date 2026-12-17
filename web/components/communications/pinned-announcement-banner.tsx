"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Megaphone } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { acknowledgeBroadcast, listPinnedAnnouncements } from "@/lib/api/communications";

function bannerColors(severity: string) {
  switch (severity) {
    case "critical":
      return "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]";
    case "warning":
      return "border-[#fde68a] bg-[#fffbeb] text-[#92400e]";
    case "success":
      return "border-[#cde8db] bg-[#effaf4] text-[#056b4b]";
    default:
      return "border-[#bfdbfe] bg-[#eff6ff] text-[#1e40af]";
  }
}

export function PinnedAnnouncementBanner() {
  const { accessToken } = useWorkspaceSession();
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ["pinned-announcements"],
    queryFn: () => listPinnedAnnouncements(accessToken!, "workspace"),
    enabled: Boolean(accessToken),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const ackMutation = useMutation({
    mutationFn: (id: string) => acknowledgeBroadcast(accessToken!, id, "workspace"),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["pinned-announcements"] }),
  });

  const pinned = data?.pinned ?? [];
  if (pinned.length === 0) return null;

  return (
    <div className="mx-4 mt-4 space-y-2 md:mx-7">
      {pinned.map((item) => (
        <div
          key={item.id}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${bannerColors(item.severity)}`}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <strong className="font-bold">{item.title}:</strong>{" "}
              <span className="opacity-90">{item.body}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {item.link_url && (
              <Link
                href={item.link_url}
                className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-current no-underline hover:bg-white"
              >
                Open
                <ArrowRight className="h-3 w-3" />
              </Link>
            )}
            <button
              type="button"
              disabled={ackMutation.isPending}
              onClick={() => ackMutation.mutate(item.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-current/20 bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-current hover:bg-white"
            >
              <Check className="h-3 w-3" />
              Acknowledge
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
