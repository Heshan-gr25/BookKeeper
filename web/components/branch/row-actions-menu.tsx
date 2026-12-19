"use client";

import { MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type RowAction = {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
};

/** Overflow menu for secondary row actions. Fixed positioning keeps it clear of table scroll clipping. */
export function RowActionsMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!position) return;
    const close = () => setPosition(null);
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        trigger.current?.focus();
      }
    };
    menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [position]);

  if (!actions.length) return null;

  const toggle = () => {
    if (position) return setPosition(null);
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) setPosition({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title="More actions"
        aria-haspopup="menu"
        aria-expanded={Boolean(position)}
        onClick={toggle}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#4b5d54] transition-colors hover:bg-[#eef3f0] hover:text-[#16261e]"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
      {position && (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          style={{ top: position.top, right: position.right }}
          className="fixed z-50 min-w-44 rounded-xl border border-[#e2e9e5] bg-white p-1 shadow-lg"
        >
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              role="menuitem"
              disabled={action.disabled}
              onClick={() => {
                setPosition(null);
                action.onSelect();
              }}
              className={
                "block w-full rounded-lg px-3 py-2 text-left text-sm font-medium disabled:opacity-50 " +
                (action.danger ? "text-[#a32035] hover:bg-[#fdf2f4]" : "text-[#16261e] hover:bg-[#f5f8f6]")
              }
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
