"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Plus, Scale, Trash2 } from "lucide-react";
import { useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCreateWorkspaceJournalMutation,
  useWorkspaceAccounts,
  useWorkspaceBooks,
} from "@/hooks/use-workspace-queries";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

type DraftLine = {
  account_id: string;
  debit_credit: "debit" | "credit";
  amount: string;
  description: string;
};

export default function NewJournalPage() {
  const router = useRouter();
  const { accessToken } = useWorkspaceSession();

  const [bookId, setBookId] = useState("");
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([
    { account_id: "", debit_credit: "debit", amount: "", description: "" },
    { account_id: "", debit_credit: "credit", amount: "", description: "" },
  ]);
  const [error, setError] = useState<string | null>(null);

  const booksQuery = useWorkspaceBooks(accessToken);
  const accountsQuery = useWorkspaceAccounts(accessToken, { limit: 200, offset: 0 });
  const createMutation = useCreateWorkspaceJournalMutation(accessToken);

  const activeBooks = booksQuery.data?.books ?? [];
  const activeAccounts = (accountsQuery.data?.accounts ?? []).filter((a) => a.is_active);

  const totalDebits = lines
    .filter((l) => l.debit_credit === "debit")
    .reduce((sum, l) => sum + (parseFloat(l.amount) || 0), 0);
  const totalCredits = lines
    .filter((l) => l.debit_credit === "credit")
    .reduce((sum, l) => sum + (parseFloat(l.amount) || 0), 0);
  const difference = Math.abs(totalDebits - totalCredits);
  const isBalanced = totalDebits > 0 && difference < 0.005;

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
          amount: Number(l.amount).toFixed(2),
          description: l.description.trim() || undefined,
        })),
      });
      router.push("/journals");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create journal entry.");
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-24 md:pb-8">
      <div>
        <Link
          href="/journals"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#5c6f64] transition-colors hover:text-[#16261e]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Journal Entries
        </Link>
        <PageHeader
          title="New journal entry"
          subtitle="Record a balanced multi-line double-entry journal draft."
        />
      </div>

      {error && (
        <Card className="border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]">
          {error}
        </Card>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Card className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Book</label>
              <CustomSelect
                value={bookId || activeBooks[0]?.id || ""}
                onChange={setBookId}
                options={activeBooks.map((b) => ({ value: b.id, label: b.name }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Entry date</label>
              <Input
                type="date"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Reference</label>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. JRN-2026-001"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Description</label>
              <Input
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Narration for this entry"
              />
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#16261e]">Line items</h2>
              <p className="text-xs text-[#6b7d73]">Add at least two balanced debit and credit lines.</p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  { account_id: "", debit_credit: "debit", amount: "", description: "" },
                ])
              }
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add line
            </Button>
          </div>

          {/* Desktop header */}
          <div className="hidden grid-cols-12 gap-3 border-b border-[#e8efeb] pb-2 text-[11px] font-semibold uppercase tracking-wide text-[#7c8982] md:grid">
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
                className="grid grid-cols-1 gap-3 rounded-xl border border-[#e8efeb] bg-[#fafcfb] p-3 md:grid-cols-12 md:items-center md:border-0 md:bg-transparent md:p-0"
              >
                <div className="md:col-span-5">
                  <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] md:hidden">
                    Account
                  </label>
                  <CustomSelect
                    value={line.account_id}
                    onChange={(val) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, account_id: val } : l))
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
                <div className="grid grid-cols-2 gap-3 md:col-span-4 md:grid-cols-4">
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] md:hidden">
                      Type
                    </label>
                    <CustomSelect
                      value={line.debit_credit}
                      onChange={(val) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? { ...l, debit_credit: val as "debit" | "credit" }
                              : l
                          )
                        )
                      }
                      options={[
                        { value: "debit", label: "Debit" },
                        { value: "credit", label: "Credit" },
                      ]}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] md:hidden">
                      Amount (LKR)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      placeholder="0.00"
                      value={line.amount}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, amount: e.target.value } : l))
                        )
                      }
                    />
                  </div>
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] md:hidden">
                    Line memo (optional)
                  </label>
                  <Input
                    placeholder="Optional memo"
                    value={line.description}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l))
                      )
                    }
                  />
                </div>
                <div className="flex justify-end md:col-span-1">
                  {lines.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove line ${idx + 1}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#829089] hover:bg-[#fdf2f4] hover:text-[#a32035]"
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
                  {formatLKR(totalDebits.toFixed(2))}
                </span>
              </div>
              <div>
                <span className="text-[#6b7d73]">Total Credits: </span>
                <span className="font-mono font-bold text-[#16261e]">
                  {formatLKR(totalCredits.toFixed(2))}
                </span>
              </div>
              {!isBalanced && totalDebits + totalCredits > 0 && (
                <div>
                  <span className="text-[#a32035]">Difference: </span>
                  <span className="font-mono font-bold text-[#a32035]">
                    {formatLKR(difference.toFixed(2))}
                  </span>
                </div>
              )}
            </div>
            <div
              className={`inline-flex items-center gap-1.5 font-semibold ${
                isBalanced ? "text-[#07865e]" : "text-[#a32035]"
              }`}
            >
              {isBalanced ? <CheckCircle2 className="h-4 w-4" /> : <Scale className="h-4 w-4" />}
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
            <Button type="submit" disabled={!isBalanced || createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Save draft"}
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
            {createMutation.isPending ? "Saving..." : "Save draft"}
          </Button>
        </div>
      </form>
    </div>
  );
}
