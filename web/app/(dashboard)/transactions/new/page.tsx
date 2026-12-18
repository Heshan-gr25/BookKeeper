"use client";

import Link from "next/link";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { transactionDefaultAccounts } from "@/features/workspace/transaction-defaults";
import { bookForPaymentMethod } from "@/features/workspace/branch-books";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRightLeft, Building2, CheckCircle2, CreditCard, FileCheck2, Info, Landmark } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCreateWorkspaceTransactionMutation,
  useWorkspaceAccounts,
  useWorkspaceBooks,
  useWorkspaceCustomers,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import { transactionDraftSchema } from "@/lib/validation/schemas";
import { getWorkspaceAccessState, getWorkspaceAccessMessage } from "@/lib/subscription-access";
import { Button, Card, Input, PageHeader, LoadError } from "@/components/ui/primitives";
import { SetupRequiredCard } from "@/components/branch/setup-card";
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
  const isReceiptMode = params.get("mode") === "receipt";
  const isPaymentMode = params.get("mode") === "payment";
  const requested = selectedBook(user?.role, params.get("book"));
  const isCashierCashMode = user?.role === "cashier" && requested === "cash";
  const hasPaymentMethodMode = isReceiptMode || isPaymentMode || isCashierCashMode;
  const permitted = writableBooks(user);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const canRead = Boolean(
    user?.permissions?.some(
      (p) =>
        p === "reports:view" ||
        p === "journal:write" ||
        p === "cashbook:write" ||
        p === "sales:write" ||
        p === "petty_cash:manage" ||
        p === "bank:reconcile",
    ),
  );
  const lookupToken = canRead && access.canWrite && permitted.length ? accessToken : null;
  const branch = useWorkspaceBooks(lookupToken);
  const allowed = writableBooks(user, branch.data?.books ?? []);
  const accountsQuery = useWorkspaceAccounts(lookupToken, { limit: 200, offset: 0 });
  const customersQuery = useWorkspaceCustomers(lookupToken, { limit: 200, offset: 0 });
  const activeCustomers = (customersQuery.data?.customers ?? []).filter((c) => c.is_active);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const createMutation = useCreateWorkspaceTransactionMutation(accessToken);
  const client = useQueryClient();
  const router = useRouter();
  const saving = useRef(false);
  const [choice, setBookType] = useState("");
  const selected = choice || requested ? allowed.find((b) => b.value === (choice || requested)) : allowed[0];
  const bookType = selected?.value ?? "";
  const [bankMethod, setBankMethod] = useState<"transfer" | "card" | "cheque">("transfer");
  const [cardNetwork, setCardNetwork] = useState("Visa");
  const [cardLast4, setCardLast4] = useState("");
  const [cardAuthCode, setCardAuthCode] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState(() => colomboBusinessDate());
  const [bankName, setBankName] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [error, setError] = useState("");
  const alertRef = useRef<HTMLDivElement>(null);
  const {
    register,
    watch,
    setValue,
    handleSubmit: submitForm,
  } = useForm({
    defaultValues: {
      transaction_date: colomboBusinessDate(),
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
  const bankAssetAccounts = activeAccounts.filter(
    (account) => account.type.toLowerCase() === "asset" && account.name.toLowerCase().includes("bank"),
  );
  const [flowDirection, setFlowDirection] = useState<"in" | "out">(
    params.get("direction") === "in"
      ? "in"
      : params.get("direction") === "out" || isPaymentMode || requested === "petty_cash"
        ? "out"
        : "in",
  );

  // Sync default flow direction when switching books.
  useEffect(() => {
    if (bookType === "petty_cash") setFlowDirection(params.get("direction") === "in" ? "in" : "out");
    else if (bookType === "cash" || bookType === "sales" || bookType === "bank") {
      setFlowDirection(
        isPaymentMode || (bookType === requested && params.get("direction") === "out") ? "out" : "in",
      );
    }
  }, [bookType, isPaymentMode, params, requested]);

  // Smart auto-fill Debit / Credit accounts according to the active book and Money In / Out direction.
  useEffect(() => {
    if (!bookType || activeAccounts.length === 0) return;
    const defaults = transactionDefaultAccounts(bookType, flowDirection, activeAccounts);
    if (defaults.debit_account_id) setValue("debit_account_id", defaults.debit_account_id);
    if (defaults.credit_account_id) setValue("credit_account_id", defaults.credit_account_id);
  }, [bookType, flowDirection, accountsQuery.data?.accounts, setValue]);

  // Keep the cash/bank side of a Bank Book entry on a bank asset account.
  // The user can still choose any valid counter-account on the other side.
  useEffect(() => {
    if (bookType !== "bank" || bankAssetAccounts.length === 0) return;
    const bankIds = new Set(bankAssetAccounts.map((account) => account.id));
    const defaults = transactionDefaultAccounts("bank", flowDirection, activeAccounts);
    if (flowDirection === "in" && !bankIds.has(debitAccountId) && defaults.debit_account_id) {
      setValue("debit_account_id", defaults.debit_account_id);
    }
    if (flowDirection === "out" && !bankIds.has(creditAccountId) && defaults.credit_account_id) {
      setValue("credit_account_id", defaults.credit_account_id);
    }
  }, [bookType, flowDirection, accountsQuery.data?.accounts, debitAccountId, creditAccountId, setValue]);
  const accountOptions = activeAccounts.map((a) => ({
    value: a.id,
    label: `${a.code} · ${a.name}${bookType === "bank" && a.name.toLowerCase().includes("bank") ? " · Bank Book" : ""}`,
  }));
  const bankAssetOptions = accountOptions.filter((option) =>
    bankAssetAccounts.some((account) => account.id === option.value),
  );
  const debitAccount = activeAccounts.find((a) => a.id === debitAccountId);
  const creditAccount = activeAccounts.find((a) => a.id === creditAccountId);
  const bankSideAccount = flowDirection === "in" ? debitAccount : creditAccount;
  const hasRequiredBankAsset = bookType !== "bank" || Boolean(
    bankSideAccount && bankAssetAccounts.some((account) => account.id === bankSideAccount.id),
  );
  const parsedAmount = draftAmount(amount);
  const hasDuplicateAccounts =
    Boolean(debitAccountId) && Boolean(creditAccountId) && debitAccountId === creditAccountId;
  const isEntryReady =
    Boolean(txnDate && description.trim()) &&
    Boolean(debitAccount) &&
    Boolean(creditAccount) &&
    !hasDuplicateAccounts &&
    hasRequiredBankAsset &&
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
  const isChequeSale = bookType === "sales" && bankMethod === "cheque";
  const instrumentSummary =
    bookType !== "bank" && !isChequeSale
      ? null
      : bankMethod === "card"
        ? `Card · ${cardNetwork}${cardLast4.trim() ? ` •••• ${cardLast4.trim()}` : ""}${cardAuthCode.trim() ? ` · Auth ${cardAuthCode.trim()}` : ""}`
        : bankMethod === "cheque"
          ? `Cheque${chequeNumber.trim() ? ` #${chequeNumber.trim()}` : ""}${bankName.trim() ? ` · ${bankName.trim()}` : ""}${chequeDate ? ` · Dated ${chequeDate}` : ""}`
          : bankName.trim()
            ? `Bank Transfer · ${bankName.trim()}`
            : "Bank Transfer";

  const handleSubmit = submitForm(async (values) => {
    if (saving.current || createMutation.isPending || createMutation.isSuccess) return;
    if (!bookType) return fail("Choose an active accounting book.");
    if (!parsedAmount)
      return fail("Enter a positive amount up to 9,999,999,999,999.99 with no fractions of a cent.");
    if ((bookType === "bank" || isChequeSale) && bankMethod === "cheque" && !chequeNumber.trim()) {
      return fail("Cheque number is required for cheque entries.");
    }
    setError("");
    const enrichedRef =
      values.reference.trim() ||
      (bankMethod === "cheque" && chequeNumber.trim()
        ? `CHQ-${chequeNumber.trim()}`
        : bookType === "bank" && bankMethod === "card" && cardLast4.trim()
          ? `CARD-${cardLast4.trim()}`
          : "");
    const enrichedDesc =
      (bookType === "bank" || isChequeSale) && instrumentSummary
        ? `${values.description.trim()} [${instrumentSummary}${payeeName.trim() ? ` · ${payeeName.trim()}` : ""}]`
        : values.description.trim();
    const result = transactionDraftSchema.safeParse({
      ...values,
      reference: enrichedRef,
      description: enrichedDesc,
      amount: parsedAmount,
    });
    if (!result.success) return fail(result.error.issues[0].message);
    if (!debitAccount || !creditAccount) return fail("Select two active accounts.");
    if (bookType === "bank" && !hasRequiredBankAsset) {
      return fail(
        bankAssetAccounts.length
          ? `Choose a bank asset account as the ${flowDirection === "in" ? "debit" : "credit"} account for this Bank Book entry.`
          : "This branch has no active bank asset account. Set up a bank asset account before recording Bank Book transactions.",
      );
    }
    saving.current = true;
    try {
      await createMutation.mutateAsync({ book_type: bookType, ...result.data });
    } catch (cause) {
      saving.current = false;
      const message = cause instanceof Error ? cause.message : "";
      fail(
        message && message !== "internal server error"
          ? message
          : "Could not record the transaction. Check the register before trying again.",
      );
      return;
    }
    void client.invalidateQueries({ queryKey: ["workspace", "transactions"] });
    void client.invalidateQueries({ queryKey: ["workspace", "posted-flow"] });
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
        <SetupRequiredCard
          icon={Landmark}
          title="Set up at least two accounts first"
          description="Double-entry transactions require a debit account and a credit account (for example, Cash and Sales Revenue) before you can record a draft."
          primaryHref="/accounts"
          primaryLabel="Open Chart of accounts →"
          secondaryLabel="Back to Transactions"
          onSecondary={() => router.push(backHref)}
        />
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

              {hasPaymentMethodMode && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Payment method
                  </span>
                  <CustomSelect
                    variant="form"
                    ariaLabel="Payment method"
                    value={bookType === "cash" ? "cash" : bankMethod}
                    onChange={(method) => {
                      if (method === "cash") {
                        setBankMethod("transfer");
                        setBookType("cash");
                      } else {
                        const instrument = method as "transfer" | "card" | "cheque";
                        const nextBook = bookForPaymentMethod(instrument, isPaymentMode ? "out" : "in");
                        if (!allowed.some((item) => item.value === nextBook)) return;
                        setBankMethod(instrument);
                        setBookType(nextBook);
                      }
                      setFlowDirection(isPaymentMode ? "out" : "in");
                    }}
                    options={[
                      { value: "cash", label: "Cash · Cash Book" },
                      ...(allowed.some((item) => item.value === "bank")
                        ? [
                            { value: "transfer", label: "Bank transfer · Bank Book" },
                            { value: "card", label: "Card · Bank Book" },
                          ]
                        : []),
                      ...((isPaymentMode
                        ? allowed.some((item) => item.value === "bank")
                        : allowed.some((item) => item.value === "sales"))
                        ? [{ value: "cheque", label: isPaymentMode ? "Cheque · Bank Book" : "Cheque sale · Sales Book" }]
                        : []),
                    ]}
                  />
                </div>
              )}

              <div className="grid gap-4 grid-cols-1 @xl/draft:grid-cols-2">
                {selected && (hasPaymentMethodMode || params.get("book")) ? (
                  <div>
                    <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Accounting book</span>
                    <div className="flex h-10 items-center rounded-xl border border-[#dce6e0] bg-[#f6f9f7] px-3.5 text-sm font-semibold text-[#16261e]">
                      {selected.label}
                    </div>
                  </div>
                ) : (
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
                )}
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

              {(bookType === "cash" || bookType === "sales" || isReceiptMode || (bookType === "bank" && hasPaymentMethodMode)) && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Customer <span className="font-normal text-[#7c8982]">(optional)</span>
                  </span>
                  <CustomSelect
                    variant="form"
                    ariaLabel="Customer"
                    placeholder="Walk-in / General customer"
                    value={selectedCustomerId}
                    onChange={(val) => {
                      setSelectedCustomerId(val);
                      const cust = activeCustomers.find((c) => c.id === val);
                      if (cust) {
                        const current = watch("description").trim();
                        if (!current) {
                          setValue(
                            "description",
                            bookType === "sales"
                              ? `Sale to ${cust.name}`
                              : `Cash sale / receipt — ${cust.name}`,
                          );
                        } else if (!current.includes(cust.name)) {
                          setValue("description", `${current} — ${cust.name}`);
                        }
                      }
                    }}
                    options={[
                      { value: "", label: "Walk-in / General customer" },
                      ...activeCustomers.map((c) => ({
                        value: c.id,
                        label: `${c.name}${c.phone ? ` · ${c.phone}` : ""}`,
                      })),
                    ]}
                  />
                </div>
              )}

              <div>
                <label htmlFor="description" className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                  Description
                </label>
                <Input
                  required
                  id="description"
                  {...register("description")}
                  placeholder={
                    bookType === "petty_cash"
                      ? flowDirection === "out"
                        ? "e.g. Office stationery, tea, courier, or transport"
                        : "e.g. Petty cash imprest replenishment from main cash"
                      : bookType === "sales"
                        ? "e.g. Counter sale or customer invoice settlement"
                        : "e.g. Cash receipt from customer"
                  }
                />
              </div>

              {bookType === "petty_cash" && flowDirection === "in" && (
                <p role="note" className="rounded-xl border border-[#dcebe2] bg-[#f1f8f4] px-3 py-2.5 text-xs leading-relaxed text-[#4a5c53]">
                  This creates a balanced transfer draft. When posted, it debits Petty Cash and credits Cash on Hand.
                </p>
              )}

              {(bookType === "bank" || isChequeSale) && (
                <div className="space-y-4 rounded-xl border border-[#e4ebe7] bg-[#fafcfb] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#5c6f64]">
                      {isChequeSale ? "Cheque sale details" : "Bank payment instrument"}
                    </span>
                    {!hasPaymentMethodMode && <div className="inline-flex rounded-xl bg-[#edf3ef] p-1">
                      {(
                        [
                          { id: "transfer", label: "Bank Transfer", icon: Building2 },
                          { id: "card", label: "Card Payment", icon: CreditCard },
                          ...(allowed.some((item) => item.value === "sales")
                            ? [{ id: "cheque", label: "Cheque sale", icon: FileCheck2 }]
                            : []),
                        ] as const
                      ).map((m) => {
                        const Icon = m.icon;
                        const active = bankMethod === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setBankMethod(m.id as "transfer" | "card" | "cheque");
                              setBookType(bookForPaymentMethod(m.id as "transfer" | "card" | "cheque", flowDirection));
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                              active
                                ? "bg-white text-[#056b4b] shadow-sm"
                                : "text-[#5c6f64] hover:text-[#16261e]"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            {m.label}
                          </button>
                        );
                      })}
                    </div>}
                  </div>

                  {bankMethod === "transfer" && (
                    <div className="grid grid-cols-1 gap-3 @xl/draft:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                          Bank / Branch name
                        </label>
                        <Input
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="e.g. Commercial Bank · Colombo"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                          Counterparty / Payee
                        </label>
                        <Input
                          value={payeeName}
                          onChange={(e) => setPayeeName(e.target.value)}
                          placeholder="e.g. Serendib Traders"
                        />
                      </div>
                    </div>
                  )}

                  {bankMethod === "card" && (
                    <div className="grid grid-cols-1 gap-3 @xl/draft:grid-cols-3">
                      <div>
                        <span className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                          Card network
                        </span>
                        <CustomSelect
                          variant="form"
                          ariaLabel="Card network"
                          value={cardNetwork}
                          onChange={setCardNetwork}
                          options={[
                            { value: "Visa", label: "Visa" },
                            { value: "Mastercard", label: "Mastercard" },
                            { value: "Amex", label: "American Express" },
                            { value: "Debit", label: "Local Debit" },
                          ]}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                          Last 4 digits
                        </label>
                        <Input
                          maxLength={4}
                          inputMode="numeric"
                          value={cardLast4}
                          onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                          placeholder="4242"
                          className="font-mono"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                          POS / Approval code
                        </label>
                        <Input
                          value={cardAuthCode}
                          onChange={(e) => setCardAuthCode(e.target.value)}
                          placeholder="e.g. AUTH-8821"
                          className="font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {bankMethod === "cheque" && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-3 @xl/draft:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                            Cheque number *
                          </label>
                          <Input
                            required
                            value={chequeNumber}
                            onChange={(e) => setChequeNumber(e.target.value)}
                            placeholder="e.g. 482910"
                            className="font-mono"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                            Cheque date (supports post-dated)
                          </label>
                          <Input
                            type="date"
                            value={chequeDate}
                            onChange={(e) => setChequeDate(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                            Issuing bank
                          </label>
                          <Input
                            value={bankName}
                            onChange={(e) => setBankName(e.target.value)}
                            placeholder="e.g. Bank of Ceylon"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                            Payee / Drawer
                          </label>
                          <Input
                            value={payeeName}
                            onChange={(e) => setPayeeName(e.target.value)}
                            placeholder="e.g. Lanka Distributors"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] font-medium text-[#92400e]">
                        Cheque entries are tagged for mandatory branch approval before posting.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-4 border-t border-[#e8efeb] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#7c8982]">
                  Double-entry accounts
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(bookType === "cash" || bookType === "petty_cash" || bookType === "bank") && (
                    <div className="inline-flex rounded-lg bg-[#edf3ef] p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setFlowDirection("in");
                          if (bankMethod === "cheque" && !isPaymentMode) setBookType("sales");
                        }}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          flowDirection === "in"
                            ? "bg-white text-[#07865e] shadow-xs"
                            : "text-[#5c6f64] hover:text-[#16261e]"
                        }`}
                      >
                        {bookType === "petty_cash" ? "Replenish fund" : "Money in"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFlowDirection("out");
                          if (bankMethod === "cheque") setBookType("bank");
                        }}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          flowDirection === "out"
                            ? "bg-white text-[#b91c1c] shadow-xs"
                            : "text-[#5c6f64] hover:text-[#16261e]"
                        }`}
                      >
                        {bookType === "petty_cash" ? "Expense voucher" : "Money out"}
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleSwapAccounts}
                    disabled={!debitAccountId && !creditAccountId}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#dce5e0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4a5c53] transition-colors hover:border-[#c3d3ca] hover:bg-[#f5f8f6] hover:text-[#16261e] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <ArrowRightLeft className="h-3 w-3" />
                    Swap Dr / Cr
                  </button>
                </div>
              </div>

              <div className="grid gap-4 grid-cols-1 @xl/draft:grid-cols-2">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    {bookType === "petty_cash"
                      ? flowDirection === "out"
                        ? "Expense reason / category (Dr)"
                        : "Petty cash box (Dr)"
                      : "Debit account"}
                  </span>
                  <CustomSelect
                    variant="form"
                    ariaLabel="Debit account"
                    placeholder="Select debit account..."
                    value={debitAccountId}
                    onChange={setDebitAccountId}
                    options={bookType === "bank" && flowDirection === "in" ? bankAssetOptions : accountOptions}
                  />
                </div>
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    {bookType === "petty_cash"
                      ? flowDirection === "out"
                        ? "Paid from (Cr)"
                        : "Funded from (Cr)"
                      : "Credit account"}
                  </span>
                  <CustomSelect
                    variant="form"
                    ariaLabel="Credit account"
                    placeholder="Select credit account..."
                    value={creditAccountId}
                    onChange={setCreditAccountId}
                    options={bookType === "bank" && flowDirection === "out" ? bankAssetOptions : accountOptions}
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

          {instrumentSummary && (
            <div className="rounded-xl border border-[#ccebd9] bg-[#f4fbf7] px-3.5 py-2 text-xs font-medium text-[#056b4b]">
              {instrumentSummary}
            </div>
          )}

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

          {bookType === "bank" && bankAssetAccounts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#f3c6cc] bg-[#fdf2f4] px-3 py-2.5 text-xs font-medium text-[#a32035]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              This branch has no active bank asset account. Set one up in the{" "}
              <Link href="/accounts" className="underline underline-offset-2">Chart of accounts</Link>{" "}
              before recording this Bank Book entry.
            </div>
          ) : bookType === "bank" && !hasRequiredBankAsset ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#f3c6cc] bg-[#fdf2f4] px-3 py-2.5 text-xs font-medium text-[#a32035]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              Select a bank asset account as the {flowDirection === "in" ? "debit" : "credit"} account for this Bank Book entry.
            </div>
          ) : hasDuplicateAccounts ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#f3c6cc] bg-[#fdf2f4] px-3 py-2.5 text-xs font-medium text-[#a32035]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              Debit and credit accounts must be different.
            </div>
          ) : isEntryReady ? (
            <div className="flex items-center gap-2 rounded-xl bg-[#e9f6ef] px-3 py-2.5 text-xs font-medium text-[#056b4b]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Balanced — ready to record.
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
                || !hasRequiredBankAsset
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
