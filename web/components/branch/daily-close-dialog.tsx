"use client";

import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Banknote, CheckCircle2, AlertTriangle } from "lucide-react";
import { BranchDialog } from "./branch-dialog";
import { Button, Input } from "@/components/ui/primitives";
import { dailyCashCloseSchema } from "@/lib/validation/schemas";
import {
  cashNoteValues,
  countDifference,
  denominationTotal,
} from "@/features/workspace/daily-cash-summary";
import { financialValue } from "@/features/workspace/branch-books";
import type { DailyCloseSummaryResponse } from "@/lib/api/workspace";

export function DailyCloseDialog({
  summary,
  pending,
  onClose,
  onSave,
}: {
  summary: DailyCloseSummaryResponse;
  pending: boolean;
  onClose: () => void;
  onSave: (values: {
    close_date: string;
    counted_cash: string;
    notes: string;
  }) => Promise<unknown>;
}) {
  const {
    register,
    watch,
    setValue,
    setError,
    handleSubmit,
    formState: { errors },
  } = useForm({ defaultValues: { counted_cash: "", notes: "" } });
  const [useCounter, setUseCounter] = useState(false);
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const [coins, setCoins] = useState("");
  const [counterError, setCounterError] = useState("");
  const [saveError, setSaveError] = useState("");
  const saving = useRef(false);
  const difference = countDifference(
    watch("counted_cash"),
    summary.expected_cash,
    summary.tolerance_lkr,
  );
  const updateCounter = (next: Record<number, string>, nextCoins: string) => {
    setQuantities(next);
    setCoins(nextCoins);
    const total = denominationTotal(next, nextCoins);
    setCounterError(
      total === null
        ? "Use whole numbers for notes and up to two decimal places for coins."
        : "",
    );
    setValue("counted_cash", total ?? "", { shouldValidate: true });
  };
  const save = handleSubmit(async (values) => {
    if (saving.current) return;
    setSaveError("");
    const parsed = dailyCashCloseSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        setError(issue.path[0] === "notes" ? "notes" : "counted_cash", {
          message: issue.message,
        });
      return;
    }
    const check = countDifference(
      parsed.data.counted_cash,
      summary.expected_cash,
      summary.tolerance_lkr,
    );
    if (!check) {
      setError("counted_cash", {
        message: "Enter a valid physical cash count.",
      });
      return;
    }
    if (check.needsReview && !parsed.data.notes) {
      setError("notes", {
        message: "Explain the difference so a manager can review the count.",
      });
      return;
    }
    saving.current = true;
    try {
      await onSave({ close_date: summary.close_date, ...parsed.data });
    } catch (failure) {
      setSaveError(
        failure instanceof Error
          ? failure.message
          : "Could not save the count. Try again.",
      );
    } finally {
      saving.current = false;
    }
  });
  return (
    <BranchDialog
      open
      title="Count the drawer"
      subtitle={`Day-end cash count for ${summary.close_date}`}
      onClose={pending ? () => undefined : onClose}
      maxWidthClassName="md:max-w-xl"
    >
      <form onSubmit={save} className="min-w-0 space-y-5 [&_input]:min-h-11">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f3f7f5] p-4 text-sm">
          <span className="text-[#61756a]">Expected in the drawer</span>
          <strong className="text-lg tabular-nums">
            {financialValue(summary.expected_cash)}
          </strong>
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold" htmlFor="closing-count">
            How much cash did you count?
          </label>
          <Input
            id="closing-count"
            inputMode="decimal"
            placeholder="Enter the physical amount in LKR"
            className="h-12 text-lg tabular-nums"
            aria-invalid={Boolean(errors.counted_cash)}
            aria-describedby="closing-count-help"
            readOnly={useCounter}
            {...register("counted_cash")}
          />
          <p id="closing-count-help" className="text-xs text-[#61756a]">
            Include notes and coins. Enter zero if the drawer is empty.
          </p>
          {errors.counted_cash && (
            <p role="alert" className="text-xs text-red-700">
              {errors.counted_cash.message}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (!useCounter) updateCounter(quantities, coins);
            setUseCounter((value) => !value);
          }}
          aria-expanded={useCounter}
        >
          <Banknote size={16} />
          {useCounter ? "Enter total manually" : "Use note counter"}
        </Button>
        {useCounter && (
          <div className="space-y-3 rounded-md border border-[#e4ebe7] p-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {cashNoteValues.map((face) => (
                <label
                  key={face}
                  className="grid min-w-0 content-start gap-1.5 text-xs text-[#61756a]"
                  htmlFor={`notes-${face}`}
                >
                  LKR {face.toLocaleString("en-LK")}
                  <Input
                    id={`notes-${face}`}
                    inputMode="numeric"
                    placeholder="0 notes"
                    value={quantities[face] ?? ""}
                    onChange={(event) =>
                      updateCounter(
                        { ...quantities, [face]: event.target.value },
                        coins,
                      )
                    }
                  />
                </label>
              ))}
            </div>
            <label
              className="grid min-w-0 gap-1.5 text-xs text-[#61756a]"
              htmlFor="closing-coins"
            >
              Coins (LKR)
              <Input
                id="closing-coins"
                inputMode="decimal"
                placeholder="0.00"
                value={coins}
                onChange={(event) =>
                  updateCounter(quantities, event.target.value)
                }
              />
            </label>
            {counterError && (
              <p role="alert" className="text-xs text-red-700">
                {counterError}
              </p>
            )}
          </div>
        )}
        {difference && (
          <div
            aria-live="polite"
            className={`space-y-2 rounded-md border p-4 text-sm ${difference.needsReview ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-100 bg-emerald-50 text-emerald-900"}`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                {difference.needsReview ? (
                  <AlertTriangle size={16} />
                ) : (
                  <CheckCircle2 size={16} />
                )}
                Difference
              </span>
              <strong className="tabular-nums">
                {financialValue(difference.difference)}
              </strong>
            </div>
            <p className="text-xs">
              {difference.needsReview
                ? `Outside the ${financialValue(summary.tolerance_lkr)} tolerance. The count will go to a manager for review.`
                : difference.difference === "0.00"
                  ? "Your count matches. Saving will close the day."
                  : "Within the branch tolerance. Saving will close the day."}
            </p>
          </div>
        )}
        <label
          className="grid min-w-0 gap-2 text-sm font-medium"
          htmlFor="closing-notes"
        >
          {difference?.needsReview
            ? "Explain the difference"
            : "Handover notes (optional)"}
          <Input
            id="closing-notes"
            placeholder={
              difference?.needsReview
                ? "What caused the difference?"
                : "Anything the next shift should know?"
            }
            {...register("notes")}
          />
          {errors.notes && (
            <span role="alert" className="block text-xs text-red-700">
              {errors.notes.message}
            </span>
          )}
        </label>
        {saveError && (
          <p role="alert" className="text-sm text-red-700">
            {saveError}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 border-t border-[#e4ebe7] pt-4 sm:flex-row sm:items-center sm:justify-end [&>button]:min-h-11">
          <Button disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={pending || Boolean(counterError && useCounter)}
          >
            {pending
              ? "Saving count…"
              : difference?.needsReview
                ? "Send count for review"
                : "Save count & close day"}
          </Button>
        </div>
      </form>
    </BranchDialog>
  );
}
