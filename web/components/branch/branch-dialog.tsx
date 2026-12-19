"use client";

import { useEffect, useRef } from "react";
import {
  ResponsiveModal,
  type ResponsiveModalProps,
} from "@/components/ui/responsive-modal";

export function BranchDialog(props: ResponsiveModalProps) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!props.open) return;
    const trigger = document.activeElement;
    const frame = requestAnimationFrame(() => {
      const modal = body.current?.closest<HTMLElement>('[role="dialog"]');
      (
        modal?.querySelector<HTMLElement>(
          "input:not(:disabled), .bk-select-trigger",
        ) ?? modal?.querySelector("button")
      )?.focus({ preventScroll: true });
    });
    function trap(event: KeyboardEvent) {
      const modal = body.current?.closest('[role="dialog"]');
      if (!modal || event.key !== "Tab") return;
      const items = Array.from(
        modal.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),a[href],[tabindex="0"]',
        ),
      ).filter(
        (el) =>
          el.getClientRects().length &&
          el.tabIndex >= 0 &&
          !el.closest("[aria-hidden=true]"),
      );
      const first = items[0],
        last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      cancelAnimationFrame(frame);
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, [props.open]);
  return (
    <ResponsiveModal {...props}>
      <div
        ref={body}
        className="min-w-0 [overflow-wrap:anywhere] [&_input]:min-h-11 [&_input]:min-w-0 [&_.bk-select-menu]:w-full! [&_.bk-select-menu]:min-w-full! [&_.bk-select-option-label]:whitespace-normal!"
      >
        {props.children}
      </div>
    </ResponsiveModal>
  );
}
