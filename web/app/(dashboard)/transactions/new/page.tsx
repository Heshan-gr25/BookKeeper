"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRightLeft, CheckCircle2, Info } from "lucide-react";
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

const BOOK_OPTIONS: {
  value: CreateTransactionPayload["book_type"];
  label: string;
  refPrefix: string;
}[] = [
  { value: "cash", label: "Cash Book", refPrefix: "CSH" },
  { value: "sales", label: "Sales Book", refPrefix: "SLS" },
  { value: "petty_cash", label: "Petty Cash Book", refPrefix: "PTC" },
  { value: "bank", label: "Bank Book", refPrefix: "BNK" },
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
  const accountOptions = activeAccounts.map((a) => ({
    value: a.id,
    label: `${a.code} · ${a.name}`,
  }));
  const debitAccount = activeAccounts.find((a) => a.id === debitAccountId);
  const creditAccount = activeAccounts.find((a) => a.id === creditAccountId);
  const parsedAmount = Number(amount) || 0;
  const hasDuplicateAccounts =
    Boolean(debitAccountId) && Boolean(creditAccountId) && debitAccountId === creditAccountId;
  const isEntryReady =
    Boolean(debitAccount) && Boolean(creditAccount) && !hasDuplicateAccounts && parsedAmount > 0;

  const selectedBook = BOOK_OPTIONS.find((b) => b.value === bookType) ?? BOOK_OPTIONS[0];
  const refPlaceholder = `e.g. ${selectedBook.refPrefix}-${txnDate.slice(0, 4) || "2026"}-001`;
  const formattedDate = (() => {
    if (!txnDate) return "—";
    const parsed = new Date(`${txnDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return txnDate;
    return parsed.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  })();
  const backHref = bookType ? `/transactions?book=${bookType}` : "/transactions";

  const handleSwapAccounts = () => {
    setDebitAccountId(creditAccountId);
    setCreditAccountId(debitAccountId);
  };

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
      <PageHeader
        title="Record book transaction"
        subtitle="Create a balanced double-entry draft transaction in your accounting books."
        backHref={backHref}
        backLabel="Back to Transactions"
      />

      {error && (
        <Card className="border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]">
          {error}
        </Card>
      )}

      <form onSubmit={handleSubmit} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="space-y-6">
          <div className="space-y-4">
            <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#7c8982]">
              Transaction details
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Accounting book
                </label>
                <CustomSelect
                  variant="form"
                  ariaLabel="Accounting book"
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
                  placeholder={refPlaceholder}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Amount (LKR)
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs font-semibold text-[#7c8982]">
                    LKR
                  </span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="pl-11 font-mono tabular-nums"
                  />
                </div>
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
          </div>

          <div className="space-y-4 border-t border-[#e8efeb] pt-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#7c8982]">
                Double-entry accounts
              </span>
              <button
                type="button"
                onClick={handleSwapAccounts}
                disabled={!debitAccountId && !creditAccountId}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#dce5e0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4a5c53] transition-colors hover:border-[#c3d3ca] hover:bg-[#f5f8f6] hover:text-[#16261e] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ArrowRightLeft className="h-3 w-3" />
                Swap Dr / Cr
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Debit account
                </label>
                <CustomSelect
                  variant="form"
                  ariaLabel="Debit account"
                  placeholder="Select debit account..."
                  value={debitAccountId}
                  onChange={setDebitAccountId}
                  options={accountOptions}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Credit account
                </label>
                <CustomSelect
                  variant="form"
                  ariaLabel="Credit account"
                  placeholder="Select credit account..."
                  value={creditAccountId}
                  onChange={setCreditAccountId}
                  options={accountOptions}
                />
              </div>
            </div>
          </div>

          {/* Desktop actions */}
          <div className="hidden items-center justify-end gap-2.5 border-t border-[#e8efeb] pt-4 md:flex">
            <Link href={backHref}>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </Link>
            <Button type="submit" variant="primary" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Recording..." : "Record transaction"}
            </Button>
          </div>
        </Card>

        {/* Live Double-Entry Summary */}
        <Card className="h-fit space-y-4 bg-[#fafcfb]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#5c6f64]">
              <ArrowRightLeft className="h-3.5 w-3.5 text-[#07865e]" />
              Entry summary
            </div>
            <span className="rounded-md bg-[#eaf6ef] px-2 py-0.5 text-[10px] font-semibold text-[#056b4b]">
              {selectedBook.label}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-[#e8efeb] bg-white px-3 py-2 text-[11px] text-[#5c6f64]">
            <span>{formattedDate}</span>
            <span
              className={
                reference.trim()
                  ? "font-mono font-semibold text-[#16261e]"
                  : "text-[#9aa59f]"
              }
            >
              {reference.trim() || "No reference"}
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-[#e4ebe7] border-l-[3px] border-l-[#07865e] bg-white p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#7c8982]">
                Debit (Dr)
              </div>
              <div
                className={`mt-1 font-semibold ${debitAccount ? "text-[#16261e]" : "text-[#829089]"}`}
              >
                {debitAccount ? `${debitAccount.code} · ${debitAccount.name}` : "Not selected"}
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-[#056b4b]">
                {formatLKR(parsedAmount)}
              </div>
            </div>
            <div className="rounded-lg border border-[#e4ebe7] border-l-[3px] border-l-[#4a5c53] bg-white p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#7c8982]">
                Credit (Cr)
              </div>
              <div
                className={`mt-1 font-semibold ${creditAccount ? "text-[#16261e]" : "text-[#829089]"}`}
              >
                {creditAccount ? `${creditAccount.code} · ${creditAccount.name}` : "Not selected"}
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-[#16261e]">
                {formatLKR(parsedAmount)}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[#e8efeb] pt-3 text-xs">
            <span className="font-semibold text-[#5c6f64]">Total Dr / Cr</span>
            <span className="font-mono font-bold tabular-nums text-[#16261e]">
              {formatLKR(parsedAmount)}
            </span>
          </div>

          {hasDuplicateAccounts ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#f3c6cc] bg-[#fdf2f4] px-3 py-2 text-xs font-medium text-[#a32035]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              Debit and credit accounts must be different.
            </div>
          ) : isEntryReady ? (
            <div className="flex items-center gap-2 rounded-lg bg-[#e9f6ef] px-3 py-2 text-xs font-medium text-[#056b4b]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Ready — will save as a balanced draft journal entry.
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-[#e4ebe7] bg-[#f4f7f5] px-3 py-2 text-xs font-medium text-[#5c6f64]">
              <Info className="h-4 w-4 shrink-0 text-[#7c8982]" />
              Select debit &amp; credit accounts and an amount to preview.
            </div>
          )}
        </Card>

        {/* Mobile Sticky Bottom Action Bar */}
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 border-t border-[#e4ebe7] bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
          <Link href={backHref} className="flex-1">
            <Button type="button" variant="secondary" className="h-11 w-full">
              Cancel
            </Button>
          </Link>
          <Button
            type="submit"
            variant="primary"
            disabled={createMutation.isPending}
            className="h-11 flex-1"
          >
            {createMutation.isPending ? "Recording..." : "Record transaction"}
          </Button>
        </div>
      </form>
    </div>
  );
}
