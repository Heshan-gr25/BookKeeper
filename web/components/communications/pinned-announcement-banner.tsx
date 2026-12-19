"use client";

import { useEffect, useRef } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useAnnouncements } from "@/hooks/use-announcement-queries";
import { useToast } from "@/components/ui/toast-provider";
import { AnnouncementActions } from "./announcement-actions";

export function PinnedAnnouncementBanner() {
  const { accessToken, user } = useWorkspaceSession();
  const { query } = useAnnouncements(accessToken ?? "", "workspace", user?.id ?? "");
  const { notify, dismiss } = useToast();
  const seen = useRef(new Set<string>());
  useEffect(() => { const shown = seen.current; return () => { for (const key of shown) dismiss(key); }; }, [dismiss]);
  useEffect(() => {
    if (!query.data) return;
    const active = new Set(query.data.pinned.map((item) => `announcement:${user?.id}:${item.id}`));
    for (const key of seen.current) if (!active.has(key)) dismiss(key);
    for (const item of query.data.pinned) {
      const key = `announcement:${user?.id}:${item.id}`;
      if (seen.current.has(key)) continue;
      seen.current.add(key);
      try { if (sessionStorage.getItem(key)) continue; sessionStorage.setItem(key, "shown"); } catch { /* In-memory deduplication still applies. */ }
      notify({ id: key, title: item.title, body: item.body, tone: item.severity, action: <AnnouncementActions item={item} token={accessToken ?? ""} identity={user?.id ?? ""} toastId={key} /> });
    }
  }, [query.data, user?.id, accessToken, notify, dismiss]);
  return null;
}
