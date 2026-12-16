"use client";

import Link from "next/link";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRightLeft, CheckCircle2, Info, Landmark } from "lucide-react";
import { useRef, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCreateWorkspaceTransactionMutation,
  useWorkspaceAccounts,
  useWorkspaceBooks,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import { transactionDraftSchema } from "@/lib/validation/schemas";
import { getWorkspaceAccessState, getWorkspaceAccessMessage } from "@/lib/subscription-access";
import { Button, Card, Input, PageHeader, LoadError } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import {
  draftNoticeKey,
  draftAmount,
  financialValue,
  selectedBook,
  writableBooks,
} from "@/features/workspace/branch-books";

export default function NewTransactionPage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const params = useSearchParams();
  const requested = selectedBook(user?.role, params.get("book"));
  const permitted = writableBooks(user);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const canRead = user?.permissions?.some((p) => p === "reports:view" || p === "journal:write");
  const lookupToken = canRead && access.canWrite && permitted.length ? accessToken : null;
  const branch = useWorkspaceBooks(lookupToken);
  const allowed = writableBooks(user, branch.data?.books ?? []);
  const accountsQuery = useWorkspaceAccounts(lookupToken, { limit: 200, offset: 0 });
  const createMutation = useCreateWorkspaceTransactionMutation(accessToken);
  const client = useQueryClient();
  const router = useRouter();
  const saving = useRef(false);
  const [choice, setBookType] = useState("");
  const selected = choice || requested ? allowed.find((b) => b.value === (choice || requested)) : allowed[0];
  const bookType = selected?.value ?? "";
  const [error, setError] = useState("");
  const alertRef = useRef<HTMLDivElement>(null);
  const {
    register,
    watch,
    setValue,
    handleSubmit: submitForm,
  } = useForm({
    defaultValues: {
      transaction_date: new Date().toISOString().slice(0, 10),
      reference: "",
      description: "",
      debit_account_id: "",
      credit_account_id: "",
      amount: "",
    },
  });
  const {
    transaction_date: txnDate,
    reference,
    description,
    debit_account_id: debitAccountId,
    credit_account_id: creditAccountId,
    amount,
  } = watch();
  const setDebitAccountId = (id: string) => setValue("debit_account_id", id);
  const setCreditAccountId = (id: string) => setValue("credit_account_id", id);

  const activeAccounts = (accountsQuery.data?.accounts ?? []).filter((a) => a.is_active);
  const accountOptions = activeAccounts.map((a) => ({
    value: a.id,
    label: `${a.code} · ${a.name}`,
  }));
  const debitAccount = activeAccounts.find((a) => a.id === debitAccountId);
  const creditAccount = activeAccounts.find((a) => a.id === creditAccountId);
  const parsedAmount = draftAmount(amount);
  const hasDuplicateAccounts =
    Boolean(debitAccountId) && Boolean(creditAccountId) && debitAccountId === creditAccountId;
  const isEntryReady =
    Boolean(txnDate && description.trim()) &&
    Boolean(debitAccount) &&
    Boolean(creditAccount) &&
    !hasDuplicateAccounts &&
    Boolean(parsedAmount);

  const refPlaceholder = `e.g. ${selected?.refPrefix}-${txnDate.slice(0, 4) || "2026"}-001`;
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

  const back = (
    <PageHeader
      title="Record transaction"
      subtitle={tenant?.name}
      backHref={backHref}
      backLabel="Back to Transactions"
    />
  );
  if (subscription.isPending) return <p role="status">Checking workspace access…</p>;
  if (!access.canWrite || !permitted.length || !canRead) {
    return (
      <>
        {back}
        <Card role="alert">
          {getWorkspaceAccessMessage(access) ||
            (!permitted.length
              ? "You cannot record transactions."
              : "This form requires access to the account list. Contact your branch administrator.")}
        </Card>
      </>
    );
  }
  if (branch.isPending) return <p role="status">Loading accounting books…</p>;
  if (branch.isError)
    return (
      <>
        {back}
        <LoadError resource="accounting books" retry={() => void branch.refetch()} variant="workspace" />
      </>
    );
  if (!allowed.length)
    return (
      <>
        {back}
        <Card role="alert">No active accounting book is available for this role.</Card>
      </>
    );
  if (createMutation.isSuccess) return <p role="status">Draft recorded. Returning to transactions…</p>;
  function fail(message: string) {
    setError(message);
    requestAnimationFrame(() => alertRef.current?.focus());
  }
  const handleSubmit = submitForm(async (values) => {
    if (saving.current || createMutation.isPending || createMutation.isSuccess) return;
    if (!bookType) return fail("Choose an active accounting book.");
    if (!parsedAmount)
      return fail("Enter a positive amount up to 9,999,999,999,999.99 with no fractions of a cent.");
    setError("");
    const result = transactionDraftSchema.safeParse({ ...values, amount: parsedAmount });
    if (!result.success) return fail(result.error.issues[0].message);
    if (!debitAccount || !creditAccount) return fail("Select two active accounts.");
    saving.current = true;
    try {
      await createMutation.mutateAsync({ book_type: bookType, ...result.data });
    } catch {
      saving.current = false;
      fail("Could not confirm the draft. Check the register before trying again.");
      return;
    }
    void client.invalidateQueries({ queryKey: ["workspace", "transactions"] });
    client.setQueryData(draftNoticeKey(user, bookType), true);
    router.push(backHref);
  });

  const displayAmount = financialValue(parsedAmount ?? "0.00");

  return (
    <div className="@container/draft mx-auto min-w-0 max-w-screen-2xl space-y-5 pb-8 [overflow-wrap:anywhere] [&_input]:min-h-11 [&_.bk-select-trigger]:min-h-11 [&_.bk-select-menu]:max-w-full! [&_.bk-select-menu]:min-w-full! [&_.bk-select-menu]:max-h-[45dvh]! [&_.bk-select-option]:h-auto! [&_.bk-select-option]:min-h-11 [&_.bk-select-option-label]:whitespace-normal!">
      {back}
      {error && (
        <div ref={alertRef} role="alert" tabIndex={-1}>
          <Card className="flex items-center gap-2.5 border-[#f3c6cc] bg-[#fdf2f4] py-3 text-xs font-medium text-[#a32035]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </Card>
        </div>
      )}
      {accountsQuery.isPending ? (
        <p role="status" className="text-xs text-[#6b7d73]">Loading accounts…</p>
      ) : accountsQuery.isError ? (
        <LoadError resource="accounts" retry={() => void accountsQuery.refetch()} variant="workspace" />
      ) : activeAccounts.length < 2 ? (
        <Card
          role="status"
          className="mx-auto flex max-w-lg flex-col items-center py-12 text-center"
        >
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-[#eaf6ef] text-[#07865e]">
            <Landmark className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-[#16261e]">
            Set up at least two accounts first
          </h2>
          <p className="mt-1.5 max-w-sm text-xs leading-5 text-[#6b7d73]">
            Double-entry transactions require a debit account and a credit account (for example,
            Cash and Sales Revenue) before you can record a draft.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <Link
              href="/accounts"
              className="inline-flex min-h-10 items-center rounded-xl bg-[#07865e] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#056b4b]"
            >
              Open Chart of accounts →
            </Link>
            <Button className="min-h-10" onClick={() => router.push(backHref)}>
              Back to Transactions
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {accountsQuery.data?.pagination?.has_more && (
            <p role="status">
              Account choices are limited to active accounts in the first{" "}
              {accountsQuery.data.pagination.limit} records.
            </p>
          )}
          <form
            onSubmit={handleSubmit}
            className="grid min-w-0 grid-cols-1 gap-6 @4xl/draft:grid-cols-[minmax(0,1fr)_360px]"
          >
        <Card className="min-w-0 space-y-6">
          <fieldset className="min-w-0 space-y-6" disabled={createMutation.isPending}>
            <div className="space-y-4">
              <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#7c8982]">
                Transaction details
              </div>

              <div className="grid gap-4 grid-cols-1 @xl/draft:grid-cols-2">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Accounting book</span>
                  <CustomSelect
                    variant="form"
                    ariaLabel="Accounting book"
                    placeholder="Choose an active book"
                    value={bookType}
                    onChange={setBookType}
                    options={allowed}
                  />
                </div>
                <div>
                  <label
                    htmlFor="transaction_date"
                    className="mb-1.5 block text-xs font-semibold text-[#4a5c53]"
                  >
                    Date
                  </label>
                  <Input type="date" required id="transaction_date" {...register("transaction_date")} />
                </div>
              </div>

              <div className="grid gap-4 grid-cols-1 @xl/draft:grid-cols-2">
                <div>
                  <label htmlFor="reference" className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Reference
                  </label>
                  <Input id="reference" {...register("reference")} placeholder={refPlaceholder} />
                </div>
                <div>
                  <label htmlFor="amount" className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Amount (LKR)
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs font-semibold text-[#7c8982]">
                      LKR
                    </span>
                    <Input
                      type="text"
                      inputMode="decimal"
                      required
                      id="amount"
                      {...register("amount")}
                      placeholder="0.00"
                      className="pl-11 font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="description" className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Description
                </label>
                <Input
                  required
                  id="description"
                  {...register("description")}
                  placeholder="e.g. Cash receipt from customer"
                />
              </div>
            </div>

            <div className="space-y-4 border-t border-[#e8efeb] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#7c8982]">
                  Double-entry accounts
                </span>
                <button
                  type="button"
                  onClick={handleSwapAccounts}
                  disabled={!debitAccountId && !creditAccountId}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-[#dce5e0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4a5c53] transition-colors hover:border-[#c3d3ca] hover:bg-[#f5f8f6] hover:text-[#16261e] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ArrowRightLeft className="h-3 w-3" />
                  Swap Dr / Cr
                </button>
              </div>

              <div className="grid gap-4 grid-cols-1 @xl/draft:grid-cols-2">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Debit account</span>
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
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Credit account</span>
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
          </fieldset>
        </Card>

        {/* Live Double-Entry Summary */}
        <Card className="sticky top-20 h-fit min-w-0 space-y-4 bg-[#fafcfb]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#5c6f64]">
              <ArrowRightLeft className="h-3.5 w-3.5 text-[#07865e]" />
              Entry summary
            </div>
            <span className="rounded-md bg-[#eaf6ef] px-2.5 py-0.5 text-[11px] font-semibold text-[#056b4b]">
              {selected?.label ?? "Choose a book"}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e8efeb] bg-white px-3.5 py-2.5 text-xs text-[#5c6f64]">
            <span>{formattedDate}</span>
            <span className={reference.trim() ? "font-mono font-semibold text-[#16261e]" : "text-[#9aa59f]"}>
              {reference.trim() || "No reference"}
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[#e4ebe7] border-l-[3px] border-l-[#07865e] bg-white p-3.5 shadow-[0_1px_2px_rgba(22,38,30,0.03)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#7c8982]">
                  Debit (Dr)
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-[#056b4b]">
                  {displayAmount}
                </span>
              </div>
              <div className={`mt-1.5 font-semibold ${debitAccount ? "text-[#16261e]" : "text-[#829089]"}`}>
                {debitAccount ? `${debitAccount.code} · ${debitAccount.name}` : "Not selected"}
              </div>
            </div>
            <div className="rounded-xl border border-[#e4ebe7] border-l-[3px] border-l-[#4a5c53] bg-white p-3.5 shadow-[0_1px_2px_rgba(22,38,30,0.03)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#7c8982]">
                  Credit (Cr)
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-[#16261e]">
                  {displayAmount}
                </span>
              </div>
              <div className={`mt-1.5 font-semibold ${creditAccount ? "text-[#16261e]" : "text-[#829089]"}`}>
                {creditAccount ? `${creditAccount.code} · ${creditAccount.name}` : "Not selected"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e8efeb] pt-3.5 text-xs">
            <span className="font-semibold text-[#5c6f64]">Total Dr / Cr</span>
            <span className="font-mono text-sm font-bold tabular-nums text-[#16261e]">
              {displayAmount}
            </span>
          </div>

          {hasDuplicateAccounts ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#f3c6cc] bg-[#fdf2f4] px-3 py-2.5 text-xs font-medium text-[#a32035]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              Debit and credit accounts must be different.
            </div>
          ) : isEntryReady ? (
            <div className="flex items-center gap-2 rounded-xl bg-[#e9f6ef] px-3 py-2.5 text-xs font-medium text-[#056b4b]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Balanced — ready to save as a draft journal entry.
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-[#e4ebe7] bg-[#f4f7f5] px-3 py-2.5 text-xs font-medium text-[#5c6f64]">
              <Info className="h-4 w-4 shrink-0 text-[#7c8982]" />
              Enter a description, date, two accounts and a positive amount.
            </div>
          )}

          <div className="flex flex-col gap-2 border-t border-[#e8efeb] pt-4">
            <Button
              className="min-h-11 w-full justify-center"
              type="submit"
              variant="primary"
              disabled={
                !bookType || createMutation.isPending || accountsQuery.isError || activeAccounts.length < 2
              }
            >
              {createMutation.isPending ? "Recording…" : "Record transaction"}
            </Button>
            <Button
              className="min-h-10 w-full justify-center"
              disabled={createMutation.isPending}
              onClick={() => router.push(backHref)}
            >
              Cancel
            </Button>
          </div>
        </Card>
      </form>
        </>
      )}
    </div>
  );
}
