"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MonitorOff } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";

export function SessionReplacedModal() {
  const router = useRouter();
  const { signOut } = useWorkspaceSession();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener("bookkeeper:session-replaced", handler);
    return () => window.removeEventListener("bookkeeper:session-replaced", handler);
  }, []);

  if (!open) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-replaced-title"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0d1912]/55 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#dce6e0] bg-white p-6 shadow-2xl">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#fef3c7] text-[#b45309]">
          <MonitorOff className="h-5 w-5" />
        </div>
        <h2
          id="session-replaced-title"
          className="mt-4 text-lg font-bold tracking-[-0.02em] text-[#16261e]"
        >
          Signed in on another device
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[#53645b]">
          Your BookKeeper session has ended because your account was just signed in from another
          browser or device. For security and audit integrity, only one active session is allowed
          at a time.
        </p>
        <p className="mt-2 text-[11px] text-[#829089]">
          If this wasn&apos;t you, sign in and reset your password immediately.
        </p>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void signOut().finally(() => {
                router.replace("/login?reason=session_replaced");
              });
            }}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-[10px] border-0 bg-[#07865e] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#056b4b]"
          >
            Sign in again
          </button>
        </div>
      </div>
    </div>
  );
}
