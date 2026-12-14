"use client";

import { useEffect, useState } from "react";
import { fetchHealth } from "@/lib/api/client";

type Status = "checking" | "online" | "offline";

// ApiStatusBadge pings GET /api/v1/health on mount to verify live CORS & backend connectivity.
export function ApiStatusBadge() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((res) => {
        if (active) setStatus(res.status === "ok" ? "online" : "offline");
      })
      .catch(() => {
        if (active) setStatus("offline");
      });
    return () => {
      active = false;
    };
  }, []);

  if (status === "online") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-[#16181F] px-3 py-1 text-xs font-medium text-emerald-400">
        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
        API Online
      </span>
    );
  }

  if (status === "offline") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/25 bg-[#16181F] px-3 py-1 text-xs font-medium text-amber-400">
        <span className="h-2 w-2 rounded-full bg-amber-400" />
        API Offline — Start Go Server
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#16181F] px-3 py-1 text-xs font-medium text-white/60">
      <span className="h-2 w-2 rounded-full bg-white/40" />
      Checking API...
    </span>
  );
}
