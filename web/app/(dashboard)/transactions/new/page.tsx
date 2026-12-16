"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRightLeft, CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCreateWorkspaceTransactionMutation,
  useWorkspaceAccounts,
} from "@/hooks/use-workspace-queries";
import type { CreateTransactionPayload } from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

const BOOK_OPTIONS: { value: CreateTransactionPayload["book_type"]; label: string }[] = [
  { value: "cash", label: "Cash Book" },
  { value: "sales", label: "Sales Book" },
  { value: "petty_cash", label: "Petty Cash Book" },
  { value: "bank", label: "Bank Book" },
];

export default function NewTransactionPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { accessToken, user } = useWorkspaceSession();

  const defaultBook: CreateTransactionPayload["book_type"] =
    user?.role === "cashier"
      ? "cash"
      : user?.role === "salesperson"
        ? "sales"
        : "cash";

  const [bookType, setBookType] = useState<CreateTransactionPayload["book_type"]>(defaultBook);
  const [txnDate, setTxnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [debitAccountId, setDebitAccountId] = useState("");
  const [creditAccountId, setCreditAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const paramBook = searchParams.get("book");
    if (
      paramBook === "cash" ||
      paramBook === "sales" ||
      paramBook === "petty_cash" ||
      paramBook === "bank"
    ) {
      if (user?.role !== "cashier" && user?.role !== "salesperson") {
        setBookType(paramBook);
      }
    }
  }, [searchParams, user?.role]);

  const accountsQuery = useWorkspaceAccounts(accessToken, { limit: 200, offset: 0 });
  const createMutation = useCreateWorkspaceTransactionMutation(accessToken);

  const activeAccounts = (accountsQuery.data?.accounts ?? []).filter((a) => a.is_active);
  const debitAccount = activeAccounts.find((a) => a.id === debitAccountId);
  const creditAccount = activeAccounts.find((a) => a.id === creditAccountId);
  const parsedAmount = Number(amount) || 0;

  const backHref = bookType ? `/transactions?book=${bookType}` : "/transactions";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!debitAccountId || !creditAccountId || debitAccountId === creditAccountId) {
      setError("Choose two distinct accounts for debit and credit.");
      return;
    }
    if (parsedAmount <= 0) {
      setError("Enter a valid amount greater than 0.");
      return;
    }
    try {
      await createMutation.mutateAsync({
        book_type: bookType,
        transaction_date: txnDate,
        reference: reference.trim(),
        description: description.trim(),
        debit_account_id: debitAccountId,
        credit_account_id: creditAccountId,
        amount: parsedAmount.toFixed(2),
      });
      router.push(backHref);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record transaction.");
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-24 md:pb-8">
      <div>
        <Link
          href={backHref}
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#5c6f64] transition-colors hover:text-[#16261e]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Transactions
        </Link>
        <PageHeader
          title="Record book transaction"
          subtitle="Create a balanced double-entry draft transaction in your accounting books."
        />
      </div>

      {error && (
        <Card className="border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]">
          {error}
        </Card>
      )}

      <form onSubmit={handleSubmit} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Accounting book
              </label>
              <CustomSelect
                value={bookType}
                onChange={(val) => setBookType(val as CreateTransactionPayload["book_type"])}
                options={BOOK_OPTIONS}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Date</label>
              <Input
                type="date"
                required
                value={txnDate}
                onChange={(e) => setTxnDate(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Reference</label>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. CSH-2026-001"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Amount (LKR)
              </label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Description</label>
            <Input
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Cash receipt from customer"
            />
          </div>

          <div className="grid gap-4 border-t border-[#e8efeb] pt-5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Debit account
              </label>
              <select
                required
                value={debitAccountId}
                onChange={(e) => setDebitAccountId(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#d6e2dc] bg-white px-3 text-sm text-[#16261e]"
              >
                <option value="">Select debit account...</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Credit account
              </label>
              <select
                required
                value={creditAccountId}
                onChange={(e) => setCreditAccountId(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#d6e2dc] bg-white px-3 text-sm text-[#16261e]"
              >
                <option value="">Select credit account...</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Desktop actions */}
          <div className="hidden items-center justify-end gap-2.5 border-t border-[#e8efeb] pt-4 md:flex">
            <Link href={backHref}>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </Link>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Recording..." : "Record transaction"}
            </Button>
          </div>
        </Card>

        {/* Live Double-Entry Summary */}
        <Card className="h-fit space-y-4 bg-[#fafcfb]">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#5c6f64]">
            <ArrowRightLeft className="h-3.5 w-3.5 text-[#07865e]" />
            Entry summary
          </div>
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[#e4ebe7] bg-white p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#7c8982]">
                Debit (Dr)
              </div>
              <div className="mt-1 font-semibold text-[#16261e]">
                {debitAccount ? `${debitAccount.code} · ${debitAccount.name}` : "Not selected"}
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-[#056b4b]">
                {formatLKR(parsedAmount)}
              </div>
            </div>
            <div className="rounded-xl border border-[#e4ebe7] bg-white p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#7c8982]">
                Credit (Cr)
              </div>
              <div className="mt-1 font-semibold text-[#16261e]">
                {creditAccount ? `${creditAccount.code} · ${creditAccount.name}` : "Not selected"}
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-[#16261e]">
                {formatLKR(parsedAmount)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-[#e9f6ef] px-3 py-2 text-xs font-medium text-[#056b4b]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Saved as a balanced draft journal entry.
          </div>
        </Card>

        {/* Mobile Sticky Bottom Action Bar */}
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 border-t border-[#e4ebe7] bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
          <Link href={backHref} className="flex-1">
            <Button type="button" variant="secondary" className="h-11 w-full">
              Cancel
            </Button>
          </Link>
          <Button type="submit" disabled={createMutation.isPending} className="h-11 flex-1">
            {createMutation.isPending ? "Recording..." : "Record transaction"}
          </Button>
        </div>
      </form>
    </div>
  );
}
