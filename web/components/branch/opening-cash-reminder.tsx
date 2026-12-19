"use client";

import { useEffect, useRef, useState } from "react";
import { Wallet } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useDailyCashOpening } from "@/hooks/use-daily-opening-queries";
import { useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { colomboBusinessDate } from "@/lib/cash-opening";
import {
  getWorkspaceAccessMessage,
  getWorkspaceAccessState,
} from "@/lib/subscription-access";
import {
  needsOpeningCash,
  openingReminderKey,
} from "@/features/workspace/opening-cash-reminder";
import { BranchDialog } from "@/components/branch/branch-dialog";
import { Button } from "@/components/ui/primitives";

export function OpeningCashReminder() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const router = useRouter();
  const pathname = usePathname();
  const [date, setDate] = useState(colomboBusinessDate);
  const [prompt, setPrompt] = useState<string | null>(null);
  const seen = useRef(new Set<string>());
  const eligible = Boolean(
    accessToken &&
      tenant?.type === "branch" &&
      user?.role === "cashier" &&
      user.permissions?.some((permission) =>
        ["cashbook:write", "journal:write", "period:close"].includes(
          permission,
        ),
      ),
  );
  const query = useDailyCashOpening(
    eligible ? accessToken : null,
    eligible ? tenant?.id : undefined,
    date,
    eligible,
  );
  const subscription = useWorkspaceSubscription(eligible ? accessToken : null);
  const access = getWorkspaceAccessState(
    subscription.data,
    subscription.error,
    subscription.isPending,
  );
  const missing = eligible && needsOpeningCash(query.data, query.isError);
  const writable = access.kind === "writable";
  const key = openingReminderKey(
    user?.id ?? "",
    tenant?.id ?? "",
    date,
    query.data?.current?.status === "rejected" ? query.data.current.id : "",
  );
  useEffect(() => {
    const refresh = () => setDate(colomboBusinessDate());
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useEffect(() => {
    if (!missing || !writable || query.isFetching || seen.current.has(key))
      return;
    try {
      if (localStorage.getItem(key)) {
        seen.current.add(key);
        return;
      }
    } catch {
      /* In-memory dismissal remains available. */
    }
    const formRequested =
      pathname === "/daily-close" &&
      new URLSearchParams(window.location.search).get("opening") === "1";
    if (!formRequested && document.querySelector('[role="dialog"]')) return;
    seen.current.add(key);
    try {
      localStorage.setItem(key, "shown");
    } catch {
      /* Storage can be disabled in embedded browsers. */
    }
    if (!formRequested) setPrompt(key);
  }, [missing, writable, query.isFetching, query.dataUpdatedAt, key, pathname]);
  const enter = () => {
    setPrompt(null);
    const params = new URLSearchParams({
      opening: "1",
      opening_date: date,
      opening_branch: tenant?.id ?? "",
      opening_request: crypto.randomUUID(),
    });
    router.push(`/daily-close?${params}#day-opening`);
  };
  if (!missing) return null;
  return (
    <>
      <button
        type="button"
        aria-label="Opening cash not recorded. View reminder"
        aria-haspopup="dialog"
        aria-expanded={prompt === key}
        title="Opening cash not recorded"
        onClick={() => setPrompt(key)}
        className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-[#dce5e0] bg-white text-[#61756a] transition-colors duration-(--duration-fast) ease-(--ease-out) hover:bg-[#f5f8f6] hover:text-[#056b4b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#07865e]"
      >
        <Wallet size={19} aria-hidden="true" />
        <span
          aria-hidden="true"
          className="absolute right-1.5 top-1.5 size-2 rounded-full bg-amber-500 ring-2 ring-white"
        />
      </button>
      <BranchDialog
        open={prompt === key}
        onClose={() => setPrompt(null)}
        title="Opening cash not recorded"
        subtitle={`${tenant?.name} · ${date}`}
        footer={
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={() => setPrompt(null)}>
              Remind me later
            </Button>
            {writable ? (
              <Button onClick={enter}>Enter opening cash</Button>
            ) : (
              <Button
                onClick={() => {
                  setPrompt(null);
                  router.push("/daily-close#day-opening");
                }}
              >
                View daily summary
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-3 text-sm leading-6">
          <p>
            The drawer opening has not been recorded for today. Count the
            physical cash and record where it came from.
          </p>
          <p className="text-[#61756a]">
            You can continue working and return using the cash-drawer icon
            beside notifications.
          </p>
          {!writable && (
            <p role="status" className="rounded-lg bg-[#f5f8f6] p-3">
              {getWorkspaceAccessMessage(access) ??
                "Checking access before opening cash can be recorded."}
            </p>
          )}
        </div>
      </BranchDialog>
    </>
  );
}
