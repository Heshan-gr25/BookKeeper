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
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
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
        setOpen(false);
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
        type="button"
        className={`account-menu-trigger${open ? " open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="profile-avatar small" aria-hidden="true">
          {initials}
        </span>
        <span className="profile-copy top-profile-copy">
          <strong>{email}</strong>
          <span>{roleLabel}</span>
        </span>
        <ChevronDown size={15} className="account-menu-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div id={menuId} className="account-menu-popover" role="menu" aria-label="Account menu">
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
      )}
    </div>
  );
}
