"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
}

export interface CustomSelectProps {
  value: string;
  options: readonly SelectOption[] | readonly string[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  icon?: ReactNode;
  align?: "left" | "right";
  variant?: "toolbar" | "form" | "compact";
  className?: string;
  disabled?: boolean;
}

function normalizeOptions(
  options: readonly SelectOption[] | readonly string[],
): SelectOption[] {
  return options.map((opt) =>
    typeof opt === "string" ? { value: opt, label: opt } : opt,
  );
}

export function CustomSelect({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder,
  icon,
  align = "left",
  variant = "toolbar",
  className = "",
  disabled = false,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const items = normalizeOptions(options);
  const foundIndex = items.findIndex((item) => item.value === value);
  const selectedIndex = foundIndex >= 0 ? foundIndex : 0;
  const selectedItem = foundIndex >= 0 ? items[foundIndex] : undefined;

  useEffect(() => {
    if (open) setActiveIndex(selectedIndex);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;

    function handleOutsideMouseDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (!containerRef.current?.contains(event.target as Node)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % items.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        setActiveIndex(0);
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        setActiveIndex(items.length - 1);
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const chosen = items[activeIndex];
        if (chosen) {
          onChange(chosen.value);
        }
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleOutsideMouseDown);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handleOutsideMouseDown);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open, items, activeIndex, selectedIndex, onChange]);

  return (
    <div
      ref={containerRef}
      className={`bk-select bk-select--${variant}${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}
    >
      <button
        ref={triggerRef}
        type="button"
        className="bk-select-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        {icon && <span className="bk-select-icon">{icon}</span>}
        <span
          className={`bk-select-value${!selectedItem && placeholder ? " is-placeholder" : ""}`}
        >
          {selectedItem?.label ??
            (value ? "Selected item (not loaded)" : placeholder || "")}
        </span>
        <ChevronDown
          size={14}
          className="bk-select-chevron"
          aria-hidden="true"
        />
      </button>

      <div
        id={listId}
        role="listbox"
        aria-label={ariaLabel}
        aria-hidden={!open}
        data-state={open ? "open" : "closed"}
        data-align={align}
        className="bk-select-menu"
      >
        {items.map((item, idx) => {
          const isSelected = item.value === value;
          const isActive = idx === activeIndex;
          return (
            <button
              key={item.value}
              type="button"
              role="option"
              tabIndex={open ? 0 : -1}
              aria-selected={isSelected}
              className={`bk-select-option${isSelected ? " is-selected" : ""}${isActive ? " is-active" : ""}`}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => {
                onChange(item.value);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <span className="bk-select-option-copy">
                <span className="bk-select-option-label">{item.label}</span>
                {item.description && (
                  <span className="bk-select-option-desc">
                    {item.description}
                  </span>
                )}
              </span>
              <Check size={14} className="bk-select-check" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
