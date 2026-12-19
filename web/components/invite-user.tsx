"use client";

import { useState } from "react";
import { issueInvitation } from "@/lib/api/auth";
import type { AuthScope } from "@/lib/api/tokens";
import { Button, Input } from "./ui/primitives";

export function InviteUser({ id, accessToken, scope, pending, initialToken, onIssued }: {
  id: string;
  accessToken: string;
  scope: AuthScope;
  pending: boolean;
  initialToken?: string;
  onIssued?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(() => initialToken ? window.location.origin + "/reset-password#token=" + encodeURIComponent(initialToken) : "");
  const [message, setMessage] = useState("");

  async function invite() {
    setBusy(true);
    setLink("");
    setMessage("");
    try {
      const result = await issueInvitation(accessToken, scope, id);
      onIssued?.();
      if (result.delivery === "manual") {
        setLink(window.location.origin + "/reset-password#token=" + encodeURIComponent(result.token));
        setMessage("Email unavailable. Share this private link directly with the recipient.");
      } else {
        setMessage("Invitation sent by email.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invitation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4 text-sm">
      <h3 className="font-bold">Account invitation</h3>
      <p>Pauses sign-in until the recipient sets a password. Each link works once for 24 hours and replaces the previous link.</p>
      <Button type="button" disabled={busy} onClick={invite}>
        {busy ? "Preparing…" : pending || link ? "Replace invitation" : "Invite user"}
      </Button>
      <p role="status">{message}</p>
      {link && <>
        <Input aria-label="Private invitation link" readOnly value={link} onFocus={e => e.target.select()} />
        <Button type="button" variant="secondary" onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            setMessage("Link copied.");
          } catch {
            setMessage("Select the link and copy it manually.");
          }
        }}>Copy link</Button>
      </>}
    </section>
  );
}

export function useCreationInvitation(accessToken: string, scope: AuthScope) {
  const [enabled, setEnabled] = useState(false);
  const [fallback, setFallback] = useState<{ id: string; email: string; token?: string } | null>(null);

  function reset() {
    setEnabled(false);
    setFallback(null);
  }

  function deliver(id: string, email: string, result?: { delivery: string; token?: string }) {
    if (!enabled) return "disabled";
    if (result?.delivery === "sent") return "sent";
    setFallback({ id, email, token: result?.token });
    return "fallback";
  }

  const toggle = (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#dce5e0] p-4">
      <span className="flex-1">
        <span className="block text-sm font-semibold text-[#16261e]">Send invitation email</span>
        <span className="mt-1 block text-xs leading-5 text-[#52675d]">
          {enabled ? "The user sets their password with a single-use link valid for 24 hours." : "No email will be sent. Share the temporary password privately."}
        </span>
      </span>
      <input type="checkbox" role="switch" aria-label="Send invitation email" checked={enabled}
        onChange={event => setEnabled(event.target.checked)}
        className="mt-0.5 h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-[#829089] p-0.5 before:block before:h-4 before:w-4 before:rounded-full before:bg-white checked:bg-[#07865e] checked:before:translate-x-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#07865e]" />
    </label>
  );

  const recovery = fallback && (
    <div className="space-y-4">
      <p role="status" className="break-words text-sm">Account created for {fallback.email}. {fallback.token ? "Email delivery was unavailable." : "Delivery could not be confirmed. You can issue a new link below."}</p>
      <InviteUser id={fallback.id} scope={scope} accessToken={accessToken} pending initialToken={fallback.token} />
    </div>
  );
  return { enabled, toggle, deliver, reset, recovery };
}
