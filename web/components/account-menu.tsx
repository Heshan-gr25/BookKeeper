"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, LogOut, ShieldCheck } from "lucide-react";

export interface AccountMenuProps {
  email: string;
  roleLabel: string;
  scopeLabel?: string;
  initials: string;
  onOpenSecurity?: () => void;
  onSignOut: () => void | Promise<void>;
}

function displayNameFromEmail(email: string): string {
  const local = email.split("@")[0]?.trim() ?? "";
  if (!local) return email;
  const parts = local
    .split(/[._-]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return email;
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
}

/**
 * Single canonical account anchor shared across both `/` (Firm Workspace)
 * and `/admin` (Product Owner Backoffice).
 */
export function AccountMenu({
  email,
  roleLabel,
  scopeLabel,
  initials,
  onOpenSecurity,
  onSignOut,
}: AccountMenuProps) {
  const displayName = displayNameFromEmail(email);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const items = popoverRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
        if (!items || items.length === 0) return;
        event.preventDefault();
        const currentIndex = Array.from(items).indexOf(document.activeElement as HTMLButtonElement);
        const nextIndex =
          event.key === "ArrowDown"
            ? (currentIndex + 1) % items.length
            : (currentIndex - 1 + items.length) % items.length;
        items[nextIndex]?.focus();
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className="account-menu-wrap" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`account-menu-trigger${open ? " open" : ""}`}
        aria-label={`Account menu for ${email}, ${roleLabel}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="profile-avatar small" aria-hidden="true">
          {initials}
        </span>
        <span className="profile-copy top-profile-copy">
          <strong>{displayName}</strong>
          <span>{roleLabel}</span>
        </span>
        <ChevronDown size={15} className="account-menu-chevron" aria-hidden="true" />
      </button>

      <div
        ref={popoverRef}
        id={menuId}
        className="account-menu-popover"
        role="menu"
        aria-label="Account menu"
        aria-hidden={!open}
        data-state={open ? "open" : "closed"}
      >
        <div className="account-menu-header">
          <strong className="account-menu-email">{email}</strong>
          <div className="account-menu-meta">
            <span className="account-menu-role">{roleLabel}</span>
            {scopeLabel && <span className="account-menu-scope">{scopeLabel}</span>}
          </div>
        </div>

        <div className="account-menu-divider" role="separator" />

        {onOpenSecurity && (
          <button
            type="button"
            role="menuitem"
            tabIndex={open ? 0 : -1}
            className="account-menu-item"
            onClick={() => {
              setOpen(false);
              onOpenSecurity();
            }}
          >
            <ShieldCheck size={15} aria-hidden="true" />
            <span>Account &amp; security</span>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          tabIndex={open ? 0 : -1}
          className="account-menu-item danger"
          onClick={() => {
            setOpen(false);
            void onSignOut();
          }}
        >
          <LogOut size={15} aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );
}
