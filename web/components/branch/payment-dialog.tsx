"use client";

import { useEffect, useState } from "react";
import { BranchDialog } from "./branch-dialog";
import { Button, Input } from "@/components/ui/primitives";
import {
  financialValue,
  normalizePaymentAmount,
} from "@/features/workspace/branch-books";

export function PaymentDialog({
  open,
  onClose,
  title,
  reference,
  outstanding,
  pending,
  onSubmit,
  showPaymentDate = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  reference: string;
  outstanding: string;
  pending: boolean;
  onSubmit: (amount: string, paymentDate: string) => Promise<unknown>;
  showPaymentDate?: boolean;
}) {
  const [amount, setAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setAmount(outstanding);
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setError("");
  }, [open, outstanding]);

  return (
    <BranchDialog
      open={open}
      onClose={pending ? () => undefined : onClose}
      title={title}
      subtitle={`Outstanding: ${financialValue(outstanding)} LKR`}
      maxWidthClassName="md:max-w-[430px]"
    >
      <form
        className="space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setError("");
          const normalized = normalizePaymentAmount(amount);
          if (!normalized) {
            setError("Enter a valid amount with no more than two decimal places.");
            return;
          }
          try {
            await onSubmit(normalized, paymentDate);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Payment failed.");
          }
        }}
      >
        {error && (
          <p role="alert" className="text-sm text-[#a32035]">
            {error}
          </p>
        )}
        <div>
          <label
            htmlFor="paymentAmount"
            className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
          >
            Payment amount (LKR) *
          </label>
          <Input
            id="paymentAmount"
            name="paymentAmount"
            required
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
          />
        </div>
        {showPaymentDate && (
          <div>
            <label
              htmlFor="paymentDate"
              className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
            >
              Payment date *
            </label>
            <Input
              id="paymentDate"
              name="paymentDate"
              type="date"
              required
              value={paymentDate}
              onChange={(event) => setPaymentDate(event.target.value)}
            />
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Recording…" : `Record payment for ${reference}`}
          </Button>
        </div>
      </form>
    </BranchDialog>
  );
}
