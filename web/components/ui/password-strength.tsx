"use client";

import { useMemo } from "react";
import { Check, Circle } from "lucide-react";
import { evaluatePasswordPolicy } from "@/lib/validation/schemas";

interface PasswordStrengthChecklistProps {
  password: string;
  alwaysShowRules?: boolean;
}

/**
 * Shared live password strength meter and guideline checklist.
 * Mirrors backend utils.ValidatePasswordStrength (8+ chars, <=72 UTF-8 bytes, upper/lower/number/special).
 */
export function PasswordStrengthChecklist({
  password,
  alwaysShowRules = false,
}: PasswordStrengthChecklistProps) {
  const evalResult = useMemo(() => evaluatePasswordPolicy(password), [password]);

  if (!alwaysShowRules && password.length === 0) {
    return null;
  }

  const rules = [
    { key: "len", label: "8+ characters", met: evalResult.hasMinLength },
    { key: "upper", label: "Uppercase (A-Z)", met: evalResult.hasUppercase },
    { key: "lower", label: "Lowercase (a-z)", met: evalResult.hasLowercase },
    { key: "num", label: "Number (0-9)", met: evalResult.hasNumber },
    { key: "sym", label: "Special (!@#$...)", met: evalResult.hasSpecial },
  ];

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-[#e6eee9] bg-[#f8fbf9] p-3">
      {password.length > 0 && (
        <div className="flex items-center gap-1.5">
          {[1, 2, 3, 4].map((seg) => (
            <div
              key={seg}
              className="h-1.5 flex-1 rounded-full transition-colors duration-200"
              style={{
                background: evalResult.score >= seg ? evalResult.barColor : "#e2eae5",
              }}
            />
          ))}
          <span
            className="ml-1.5 text-[11px] font-semibold tabular-nums"
            style={{ color: evalResult.barColor }}
          >
            {evalResult.label}
          </span>
        </div>
      )}

      <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-1 p-0 text-[11px]">
        {rules.map((rule) => (
          <li
            key={rule.key}
            className={`flex items-center gap-1.5 transition-colors duration-150 ${
              rule.met ? "font-semibold text-[#07865e]" : "text-[#6b7d73]"
            }`}
          >
            {rule.met ? (
              <Check className="h-3 w-3 shrink-0 text-[#07865e]" aria-hidden="true" />
            ) : (
              <Circle className="h-2.5 w-2.5 shrink-0 text-[#9aa8a0]" aria-hidden="true" />
            )}
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>

      {!evalResult.withinMaxBytes && (
        <p className="m-0 text-[11px] font-medium text-[#dc2626]">
          Password exceeds the 72-byte bcrypt limit.
        </p>
      )}
    </div>
  );
}
