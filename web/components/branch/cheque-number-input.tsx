"use client";

import type { InputHTMLAttributes } from "react";
import { Input } from "@/components/ui/primitives";
import {
  canonicalChequeNumber,
  chequeNumberCaret,
  deleteChequeSeparator,
  formatChequeNumber,
} from "@/lib/cheque-number";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "maxLength"
> & {
  value: string;
  onValueChange: (value: string) => void;
};

export function ChequeNumberInput({
  value,
  onValueChange,
  className = "",
  ...props
}: Props) {
  const restoreCaret = (input: HTMLInputElement, position: number) =>
    requestAnimationFrame(() => {
      if (document.activeElement === input)
        input.setSelectionRange(position, position);
    });
  return (
    <Input
      {...props}
      className={`font-mono tabular-nums ${className}`}
      inputMode="numeric"
      autoComplete="off"
      maxLength={124}
      value={formatChequeNumber(value)}
      onChange={(event) => {
        const input = event.currentTarget;
        const raw = canonicalChequeNumber(input.value).slice(0, 100);
        const prefix = canonicalChequeNumber(
          input.value.slice(0, input.selectionStart ?? input.value.length),
        );
        const caret = /^\d*$/.test(raw)
          ? chequeNumberCaret(Math.min(prefix.length, raw.length))
          : prefix.length;
        onValueChange(raw);
        restoreCaret(input, caret);
      }}
      onKeyDown={(event) => {
        props.onKeyDown?.(event);
        if (
          event.defaultPrevented ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey
        )
          return;
        const input = event.currentTarget;
        const edit = deleteChequeSeparator(
          input.value,
          input.selectionStart ?? 0,
          input.selectionEnd ?? 0,
          event.key,
        );
        if (edit) {
          event.preventDefault();
          onValueChange(edit.value);
          restoreCaret(input, edit.caret);
        }
      }}
    />
  );
}
