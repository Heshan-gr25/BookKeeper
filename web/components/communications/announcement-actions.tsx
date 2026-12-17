"use client";

import Link from "next/link";
import type { PinnedAnnouncementItem } from "@/lib/api/communications";
import { useAnnouncements } from "@/hooks/use-announcement-queries";
import { useToast } from "@/components/ui/toast-provider";

export function AnnouncementActions({ item, token, identity, scope = "workspace", toastId }: { item: PinnedAnnouncementItem; token: string; identity: string; scope?: "workspace" | "admin"; toastId?: string }) {
  const { acknowledge } = useAnnouncements(token, scope, identity);
  const { dismiss } = useToast();
  return <>{item.link_url && <Link href={item.link_url} className="font-semibold text-[#056b4b] hover:underline">Open</Link>}{item.require_ack && <button type="button" disabled={acknowledge.isPending} className="rounded-md border border-[#dce5e0] px-2.5 py-1 font-semibold text-[#056b4b] disabled:opacity-50" onClick={() => acknowledge.mutate(item.id, { onSuccess: () => { if (toastId) dismiss(toastId); } })}>{acknowledge.isPending ? "Saving..." : "Acknowledge"}</button>}{acknowledge.error && <span role="alert" className="text-red-700">Could not acknowledge. Try again.</span>}</>;
}
