"use client";

import Link from "next/link";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { useRouter } from "next/navigation";
import { CheckCircle2, Plus, Scale, Trash2 } from "lucide-react";
import { useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCreateWorkspaceJournalMutation,
  useWorkspaceAccounts,
  useWorkspaceBooks,
} from "@/hooks/use-workspace-queries";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import {
  centsToDecimal,
  decimalToCents,
  draftAmount,
  financialValue,
  centsAdd,
  centsCompare,
  centsSubtract,
} from "@/features/workspace/branch-books";
import { useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";

type DraftLine = {
  account_id: string;
  debit_credit: "debit" | "credit";
  amount: string;
  description: string;
};

export default function NewJournalPage() {
  const router = useRouter();
  const { accessToken, user } = useWorkspaceSession();
  const canWrite = user?.permissions?.includes("journal:write") ?? false;
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(
    subscription.data,
    subscription.error,
    subscription.isPending,
  );

  const [bookId, setBookId] = useState("");
  const [entryDate, setEntryDate] = useState(() =>
    colomboBusinessDate(),
  );
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([
    { account_id: "", debit_credit: "debit", amount: "", description: "" },
    { account_id: "", debit_credit: "credit", amount: "", description: "" },
  ]);
  const [error, setError] = useState<string | null>(null);

  const booksQuery = useWorkspaceBooks(accessToken);
  const accountsQuery = useWorkspaceAccounts(accessToken, {
    limit: 200,
    offset: 0,
  });
  const createMutation = useCreateWorkspaceJournalMutation(accessToken);

  const activeBooks = booksQuery.data?.books ?? [];
  const activeAccounts = (accountsQuery.data?.accounts ?? []).filter(
    (a) => a.is_active,
  );

  const linesWithAmounts = lines.map((line) => ({
    ...line,
    normalizedAmount: draftAmount(line.amount),
  }));
  const debitCents = linesWithAmounts
    .filter((line) => line.debit_credit === "debit")
    .reduce((sum, line) => centsAdd(sum, decimalToCents(line.normalizedAmount)), "0");
  const creditCents = linesWithAmounts
    .filter((line) => line.debit_credit === "credit")
    .reduce((sum, line) => centsAdd(sum, decimalToCents(line.normalizedAmount)), "0");
  const isBalanced =
    centsCompare(debitCents, "0") > 0 &&
    centsCompare(debitCents, creditCents) === 0 &&
    linesWithAmounts.every((line) => line.account_id && line.normalizedAmount);
  const differenceCents =
    centsCompare(debitCents, creditCents) >= 0
      ? centsSubtract(debitCents, creditCents)
      : centsSubtract(creditCents, debitCents);

  if (subscription.isPending) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="New journal entry" subtitle="Checking workspace access." />
        <p role="status">Checking workspace access…</p>
      </div>
    );
  }
  if (!access.canWrite || !canWrite) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader
          title="New journal entry"
          subtitle="This action is not available for the current account."
          backHref="/journals"
          backLabel="Back to Journal Entries"
        />
        <Card role="alert">
          {getWorkspaceAccessMessage(access) || "You do not have permission to create journal entries."}
        </Card>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isBalanced) {
      setError("Debits must equal credits before saving.");
      return;
    }
    const targetBookId = bookId || activeBooks[0]?.id || "";
    if (!targetBookId) {
      setError("Select an accounting book.");
      return;
    }
    try {
      await createMutation.mutateAsync({
        book_id: targetBookId,
        entry_date: `${entryDate}T00:00:00Z`,
        reference: reference.trim(),
        description: description.trim(),
        line_items: lines.map((l) => ({
          account_id: l.account_id,
          debit_credit: l.debit_credit,
          amount: draftAmount(l.amount) ?? "0.00",
          description: l.description.trim() || undefined,
        })),
      });
      router.push("/journals");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create journal entry.",
      );
    }
  };

  return (
    <div className="@container/journal mx-auto min-w-0 max-w-5xl [overflow-wrap:anywhere] [&_.bk-select-menu]:min-w-full! [&_.bk-select-menu]:w-full! [&_.bk-select-option-label]:whitespace-normal! [&_.bk-select-option-label]:[overflow-wrap:anywhere] [&_.bk-select]:min-w-0! [&_.bk-select-trigger]:min-w-0! [&_.bk-select-trigger]:min-h-11! [&_input]:min-h-11 [&_input]:min-w-0 [&_input]:scroll-mb-24 space-y-5 pb-24 md:pb-8">
      <PageHeader
        title="New journal entry"
        subtitle="Record a balanced journal. Branch settings determine whether it stays a draft, posts, or needs approval."
        backHref="/journals"
        backLabel="Back to Journal Entries"
      />

      {error && (
        <Card
          role="alert"
          className="border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]"
        >
          {error}
        </Card>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {booksQuery.isError ? (
          <div role="alert" className="text-sm">
            Could not load books.{" "}
            <Button
              type="button"
              variant="secondary"
              onClick={() => void booksQuery.refetch()}
            >
              Retry books
            </Button>
          </div>
        ) : (
          (booksQuery.isLoading || !activeBooks.length) && (
            <p role="status">
              {booksQuery.isLoading ? "Loading books…" : "No books available."}
            </p>
          )
        )}
        <Card className="space-y-4">
          <h2 className="text-sm font-bold">Entry details</h2>
          <div className="grid gap-4 @lg/journal:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Book
              </label>
              <CustomSelect
                ariaLabel="Book"
                variant="form"
                value={bookId || activeBooks[0]?.id || ""}
                onChange={setBookId}
                options={activeBooks.map((b) => ({
                  value: b.id,
                  label: b.name,
                }))}
              />
            </div>
            <div>
              <label
                className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="entryDate"
              >
                Entry date
              </label>
              <Input
                id="entryDate"
                type="date"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
              />
            </div>
            <div>
              <label
                className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="reference"
              >
                Reference
              </label>
              <Input
                id="reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. JRN-2026-001"
              />
            </div>
            <div>
              <label
                className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="description"
              >
                Description
              </label>
              <Input
                id="description"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Narration for this entry"
              />
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#16261e]">
                Line items · {lines.length}
              </h2>
              <p className="text-xs text-[#6b7d73]">
                Add at least two balanced debit and credit lines.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  {
                    account_id: "",
                    debit_credit: "debit",
                    amount: "",
                    description: "",
                  },
                ])
              }
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add line
            </Button>
          </div>

          {accountsQuery.isError ? (
            <div role="alert" className="text-sm">
              Could not load accounts.{" "}
              <Button
                type="button"
                variant="secondary"
                onClick={() => void accountsQuery.refetch()}
              >
                Retry accounts
              </Button>
            </div>
          ) : (
            <p role="status" className="text-xs">
              {accountsQuery.isLoading
                ? "Loading accounts…"
                : !activeAccounts.length
                  ? "No active accounts in the loaded results."
                  : accountsQuery.data?.pagination?.has_more
                    ? "Only active accounts from the first 200 results are shown."
                    : null}
            </p>
          )}
          {/* Desktop header */}
          <div className="hidden grid-cols-12 gap-3 border-b border-[#e8efeb] pb-2 text-[11px] font-semibold uppercase tracking-wide text-[#7c8982] @4xl/journal:grid">
            <div className="col-span-5">Account</div>
            <div className="col-span-2">Type</div>
            <div className="col-span-2">Amount (LKR)</div>
            <div className="col-span-2">Line memo</div>
            <div className="col-span-1 text-right">Remove</div>
          </div>

          <div className="space-y-3">
            {lines.map((line, idx) => (
              <div
                key={idx}
                role="group"
                aria-label={`Line ${idx + 1}`}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[#e8efeb] bg-[#fafcfb] p-3 @4xl/journal:grid-cols-12 @4xl/journal:items-center @4xl/journal:border-0 @4xl/journal:bg-transparent @4xl/journal:p-0"
              >
                <div className="text-xs font-bold @4xl/journal:hidden">
                  Line {idx + 1}
                </div>
                <div className="@4xl/journal:col-span-5">
                  <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/journal:hidden">
                    Account
                  </label>
                  <CustomSelect
                    ariaLabel={`Account for line ${idx + 1}`}
                    variant="form"
                    value={line.account_id}
                    onChange={(val) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, account_id: val } : l,
                        ),
                      )
                    }
                    options={[
                      { value: "", label: "Select account..." },
                      ...activeAccounts.map((a) => ({
                        value: a.id,
                        label: `${a.code} · ${a.name}`,
                      })),
                    ]}
                  />
                </div>
                <div className="grid grid-cols-1 @sm/journal:grid-cols-2 gap-3 @4xl/journal:col-span-4 @4xl/journal:grid-cols-4">
                  <div className="@4xl/journal:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/journal:hidden">
                      Type
                    </label>
                    <CustomSelect
                      ariaLabel={`Type for line ${idx + 1}`}
                      variant="form"
                      value={line.debit_credit}
                      onChange={(val) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? {
                                  ...l,
                                  debit_credit: val as "debit" | "credit",
                                }
                              : l,
                          ),
                        )
                      }
                      options={[
                        { value: "debit", label: "Debit" },
                        { value: "credit", label: "Credit" },
                      ]}
                    />
                  </div>
                  <div className="@4xl/journal:col-span-2">
                    <label
                      htmlFor={`amount-${idx}`}
                      className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/journal:hidden"
                    >
                      Amount (LKR)
                    </label>
                    <Input
                      id={`amount-${idx}`}
                      aria-label={`Amount (LKR) for line ${idx + 1}`}
                      className="tabular-nums"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      placeholder="0.00"
                      value={line.amount}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, amount: e.target.value } : l,
                          ),
                        )
                      }
                    />
                  </div>
                </div>
                <div className="@4xl/journal:col-span-2">
                  <label
                    htmlFor={`memo-${idx}`}
                    className="mb-1 block text-[11px] font-semibold text-[#5c6f64] @4xl/journal:hidden"
                  >
                    Line memo (optional)
                  </label>
                  <Input
                    id={`memo-${idx}`}
                    aria-label={`Line memo (optional) for line ${idx + 1}`}
                    placeholder="Optional memo"
                    value={line.description}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, description: e.target.value } : l,
                        ),
                      )
                    }
                  />
                </div>
                <div className="flex justify-end @4xl/journal:col-span-1">
                  {lines.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove line ${idx + 1}`}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#829089] hover:bg-[#fdf2f4] hover:text-[#a32035]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Balance Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e4ebe7] bg-[#f5f8f6] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <span className="text-[#6b7d73]">Total Debits: </span>
                <span className="font-mono font-bold text-[#16261e]">
                  {financialValue(centsToDecimal(debitCents))}
                </span>
              </div>
              <div>
                <span className="text-[#6b7d73]">Total Credits: </span>
                <span className="font-mono font-bold text-[#16261e]">
                  {financialValue(centsToDecimal(creditCents))}
                </span>
              </div>
              {!isBalanced &&
                centsCompare(centsAdd(debitCents, creditCents), "0") > 0 && (
                <div>
                  <span className="text-[#a32035]">Difference: </span>
                  <span className="font-mono font-bold text-[#a32035]">
                    {financialValue(centsToDecimal(differenceCents))}
                  </span>
                </div>
              )}
            </div>
            <div
              role="status"
              className={`inline-flex items-center gap-1.5 font-semibold ${
                isBalanced ? "text-[#07865e]" : "text-[#a32035]"
              }`}
            >
              {isBalanced ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <Scale className="h-4 w-4" />
              )}
              {isBalanced ? "Balanced" : "Out of balance"}
            </div>
          </div>

          {/* Desktop actions */}
          <div className="hidden items-center justify-end gap-2.5 border-t border-[#e8efeb] pt-4 md:flex">
            <Link href="/journals">
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </Link>
            <Button
              type="submit"
              disabled={!isBalanced || createMutation.isPending}
            >
              {createMutation.isPending ? "Saving..." : "Save journal"}
            </Button>
          </div>
        </Card>

        {/* Mobile Sticky Bottom Action Bar */}
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 border-t border-[#e4ebe7] bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
          <Link href="/journals" className="flex-1">
            <Button type="button" variant="secondary" className="h-11 w-full">
              Cancel
            </Button>
          </Link>
          <Button
            type="submit"
            disabled={!isBalanced || createMutation.isPending}
            className="h-11 flex-1"
          >
            {createMutation.isPending ? "Saving..." : "Save journal"}
          </Button>
        </div>
      </form>
    </div>
  );
}
