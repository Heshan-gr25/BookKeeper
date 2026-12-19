"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { CheckCircle2, Wallet } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useDailyCashOpening,
  useDailyCashOpeningMutations,
} from "@/hooks/use-daily-opening-queries";
import {
  useWorkspaceAccounts,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import {
  getWorkspaceAccessMessage,
  getWorkspaceAccessState,
} from "@/lib/subscription-access";
import { cashOpeningDifference, colomboBusinessDate } from "@/lib/cash-opening";
import { dailyCashOpeningSchema } from "@/lib/validation/schemas";
import { financialValue } from "@/features/workspace/branch-books";
import { BranchDialog } from "@/components/branch/branch-dialog";
import { CustomSelect } from "@/components/ui/custom-select";
import { Button, Card, Input } from "@/components/ui/primitives";

export function DailyCashOpeningPanel({
  date,
  autoOpenRequest,
  onAutoOpened,
}: {
  date: string;
  autoOpenRequest?: string;
  onAutoOpened?: (requestID: string) => void;
}) {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const query = useDailyCashOpening(accessToken, tenant?.id, date);
  const { submit } = useDailyCashOpeningMutations(accessToken, tenant?.id);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(
    subscription.data,
    subscription.error,
    subscription.isPending,
  );
  const canSubmit =
    user?.permissions?.some((permission) =>
      ["cashbook:write", "journal:write", "period:close"].includes(permission),
    ) ?? false;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ defaultValues: { counted_cash: "", notes: "" } });
  const saving = useRef(false);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("");
  const [cashAccount, setCashAccount] = useState("");
  const [sourceAccount, setSourceAccount] = useState("");
  const [fundingAmount, setFundingAmount] = useState("");
  const [fundingDate, setFundingDate] = useState(date);
  const accounts = useWorkspaceAccounts(accessToken, { limit: 200, offset: 0 });
  const active = (accounts.data?.accounts ?? []).filter(
    (account) => account.is_active,
  );
  const cashAccounts = active.filter(
    (account) =>
      account.type === "asset" &&
      (account.book_purpose === "cash" ||
        (!account.book_purpose &&
          /cash/i.test(account.name) &&
          !/petty|bank/i.test(account.name))),
  );
  const cashID =
    cashAccount || (cashAccounts.length === 1 ? cashAccounts[0].id : "");
  const sourceAccounts = active.filter(
    (account) =>
      account.id !== cashID &&
      (source === "opening"
        ? account.type === "equity"
        : account.type === "asset" && /cash|bank/i.test(account.name)),
  );
  const sourceID =
    sourceAccount || (sourceAccounts.length === 1 ? sourceAccounts[0].id : "");
  const funded = source === "opening" || source === "transfer";
  const canFund = user?.permissions?.includes("journal:write") ?? false;
  const [sourceError, setSourceError] = useState("");
  const data = query.data;
  const current = data?.current;
  const saved = current && current.status !== "rejected";
  const lastAutoRequest = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      !autoOpenRequest ||
      lastAutoRequest.current === autoOpenRequest ||
      query.isFetching ||
      query.isError ||
      !data ||
      saved ||
      data.day_closed ||
      !canSubmit ||
      !access.canWrite
    )
      return;
    lastAutoRequest.current = autoOpenRequest;
    onAutoOpened?.(autoOpenRequest);
    setSourceError("");
    setOpen(true);
  }, [
    autoOpenRequest,
    onAutoOpened,
    query.isFetching,
    query.isError,
    data,
    saved,
    canSubmit,
    access.canWrite,
  ]);
  const save = handleSubmit(async (values) => {
    if (saving.current) return;
    const parsed = dailyCashOpeningSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        setError(issue.path[0] === "notes" ? "notes" : "counted_cash", {
          message: issue.message,
        });
      return;
    }
    setSourceError("");
    if (
      !source ||
      (funded &&
        (!canFund ||
          !cashID ||
          !sourceID ||
          !/[1-9]/.test(parsed.data.counted_cash)))
    ) {
      setSourceError(
        "Choose where the cash came from and the accounts for a positive opening amount.",
      );
      return;
    }
    if (funded) {
      const difference = cashOpeningDifference(
        fundingAmount,
        parsed.data.counted_cash,
      );
      if (
        !/^\d{1,13}(\.\d{1,2})?$/.test(fundingAmount) ||
        !/[1-9]/.test(fundingAmount) ||
        difference === null ||
        (!difference.startsWith("-") && difference !== "0.00") ||
        !/^\d{4}-\d{2}-\d{2}$/.test(fundingDate) ||
        fundingDate > date
      ) {
        setSourceError(
          "Enter a positive funding amount no greater than the physical count, and a funding date on or before the opening date.",
        );
        return;
      }
    }
    saving.current = true;
    try {
      await submit.mutateAsync({
        open_date: date,
        ...parsed.data,
        source: source as "recorded" | "opening" | "transfer",
        ...(funded
          ? {
              cash_account_id: cashID,
              source_account_id: sourceID,
              funding_amount: fundingAmount,
              funding_date: fundingDate,
            }
          : {}),
      });
      setOpen(false);
    } catch {
      /* The mutation error is shown below the form. */
    } finally {
      saving.current = false;
    }
  });
  return (
    <Card
      id="day-opening"
      className="flex h-full min-h-64 min-w-0 scroll-mt-6 flex-col gap-3 rounded-xl p-5"
    >
      {query.isPending ? (
        <p role="status" className="text-sm text-[#61756a]">
          Loading opening cash...
        </p>
      ) : query.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          <p>Opening cash could not be loaded.</p>
          <Button onClick={() => query.refetch()}>Try again</Button>
        </div>
      ) : (
        data && (
          <>
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <h2 className="flex min-w-0 items-center gap-3 text-sm font-semibold">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${saved ? "bg-emerald-50 text-emerald-800" : "bg-[#f0f5f2] text-[#61756a]"}`}
                >
                  {saved ? <CheckCircle2 size={19} /> : <Wallet size={19} />}
                </span>
                {saved ? "Opening cash saved" : "Start with your opening cash"}
              </h2>
              {saved && (
                <strong className="self-center text-lg font-semibold tracking-tight tabular-nums">
                  {financialValue(current.counted_cash)}
                </strong>
              )}
            </div>
            <p className="text-xs leading-5 text-[#61756a]">
              {saved
                ? `Recorded at ${new Date(current.created_at).toLocaleTimeString("en-LK", { timeZone: "Asia/Colombo", hour: "2-digit", minute: "2-digit" })}.`
                : "Record the cash in the drawer and choose where it came from."}
            </p>
            {saved ? (
              <>
                {current.funding_journal_id && (
                  <p className="text-xs text-[#61756a]">
                    {current.funding_journal_state === "posted"
                      ? "Accounting balance updated."
                      : current.funding_journal_state === "pending_approval"
                        ? "Accounting entry sent for approval."
                        : "Accounting entry saved."}{" "}
                    <Link
                      href="/journals"
                      className="font-semibold text-[#056b4b] underline"
                    >
                      View accounting entry
                    </Link>
                  </p>
                )}
                {current.notes && (
                  <p className="whitespace-pre-wrap rounded-lg bg-[#f6f9f7] px-3 py-2 text-xs leading-5 text-[#61756a]">
                    {current.notes}
                  </p>
                )}
                <details className="mt-auto border-t border-[#edf2ef] pt-4 text-xs leading-5 text-[#61756a]">
                  <summary className="w-fit cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600">
                    How this amount is used
                  </summary>
                  <div className="mt-2 max-w-2xl space-y-2 leading-relaxed">
                    <p>
                      The starting cash supplies this day's drawer calculation.
                      New funds update accounting balances when saved, unless
                      approval is required. Cash already recorded does not
                      create another entry.
                    </p>
                    <p>
                      Accounting opening for reference:{" "}
                      {financialValue(current.expected_cash)}. This can differ
                      from the amount assigned to the drawer.
                    </p>
                  </div>
                </details>
              </>
            ) : (
              <>
                {current?.status === "rejected" && (
                  <p className="text-sm text-amber-900">
                    The previous opening was rejected. Enter the correct
                    starting amount.
                  </p>
                )}
                {data.has_posted_movements && (
                  <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    Cash transactions are already posted for this date. Enter
                    the amount held before those transactions, rather than the
                    current total.
                  </p>
                )}
                {data.day_closed ? (
                  <p className="text-sm text-[#61756a]">
                    This day already has a closing count. Its opening cannot be
                    changed.
                  </p>
                ) : canSubmit && access.canWrite ? (
                  <>
                    <div className="mt-auto min-h-28 space-y-3 border-t border-[#edf2ef] pt-4">
                      <Button
                        variant="primary"
                        className="min-h-11 w-full rounded-lg sm:w-auto"
                        disabled={date > colomboBusinessDate()}
                        onClick={() => {
                          submit.reset();
                          setSourceError("");
                          setOpen(true);
                        }}
                      >
                        Enter opening cash
                      </Button>
                      <p className="text-xs leading-5 text-[#61756a]">
                        Save the starting drawer count for this business date.
                      </p>
                    </div>
                    {open && (
                      <BranchDialog
                        open
                        title="Opening cash"
                        subtitle={date}
                        onClose={() => {
                          if (!saving.current) setOpen(false);
                        }}
                        maxWidthClassName="md:max-w-lg"
                      >
                        <form
                          onSubmit={save}
                          className="min-w-0 space-y-4 [&_input]:min-h-11 [&_.bk-select-trigger]:min-h-11 [&_.bk-select-menu]:w-full! [&_.bk-select-menu]:min-w-full!"
                        >
                          <div className="space-y-2">
                            <p className="text-sm font-medium">
                              Where did the cash come from?
                            </p>
                            <CustomSelect
                              ariaLabel="Opening cash source"
                              variant="form"
                              value={source}
                              onChange={(value) => {
                                setSource(value);
                                setSourceAccount("");
                                setSourceError("");
                              }}
                              placeholder="Choose the source"
                              options={[
                                {
                                  value: "recorded",
                                  label: "Business cash already recorded",
                                },
                                ...(canFund
                                  ? [
                                      {
                                        value: "opening",
                                        label:
                                          "Existing cash being brought into the system",
                                      },
                                      {
                                        value: "transfer",
                                        label:
                                          "From a bank or another cash account",
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          </div>
                          {funded && (
                            <>
                              <div className="grid gap-3 sm:grid-cols-2">
                                <label className="grid min-w-0 content-start gap-1.5 text-xs font-medium">
                                  Amount not yet recorded in the accounts
                                  <Input
                                    inputMode="decimal"
                                    value={fundingAmount}
                                    onChange={(event) =>
                                      setFundingAmount(event.target.value)
                                    }
                                    placeholder="Enter only the new funding amount"
                                  />
                                </label>
                                <label className="grid min-w-0 content-start gap-1.5 text-xs font-medium">
                                  Funding accounting date
                                  <Input
                                    type="date"
                                    max={date}
                                    value={fundingDate}
                                    onChange={(event) =>
                                      setFundingDate(event.target.value)
                                    }
                                  />
                                </label>
                              </div>
                              {accounts.isError ? (
                                <p
                                  role="alert"
                                  className="text-sm text-red-700"
                                >
                                  Accounts could not be loaded.{" "}
                                  <button
                                    type="button"
                                    onClick={() => void accounts.refetch()}
                                  >
                                    Try again
                                  </button>
                                </p>
                              ) : accounts.isPending ? (
                                <p role="status" className="text-sm">
                                  Loading accounts...
                                </p>
                              ) : (
                                <>
                                  {cashAccounts.length !== 1 && (
                                    <CustomSelect
                                      ariaLabel="Receiving cash account"
                                      variant="form"
                                      value={cashID}
                                      onChange={(value) => {
                                        setCashAccount(value);
                                        setSourceAccount("");
                                      }}
                                      placeholder="Receiving cash account"
                                      options={cashAccounts.map((account) => ({
                                        value: account.id,
                                        label: `${account.code} - ${account.name}`,
                                      }))}
                                    />
                                  )}
                                  {sourceAccounts.length !== 1 && (
                                    <CustomSelect
                                      ariaLabel="Source account"
                                      variant="form"
                                      value={sourceID}
                                      onChange={setSourceAccount}
                                      placeholder={
                                        source === "opening"
                                          ? "Choose equity account"
                                          : "Choose bank or cash account"
                                      }
                                      options={sourceAccounts.map(
                                        (account) => ({
                                          value: account.id,
                                          label: `${account.code} - ${account.name}`,
                                        }),
                                      )}
                                    />
                                  )}
                                </>
                              )}
                              <p className="text-xs leading-5 text-[#61756a]">
                                Updates accounting balances when saved. Entries
                                needing approval are sent for review
                                automatically. Use only for money that has not
                                been recorded.
                              </p>
                            </>
                          )}
                          {source === "recorded" && (
                            <p className="text-xs text-[#61756a]">
                              Records the starting drawer count without
                              duplicating an existing accounting entry.
                            </p>
                          )}
                          <div className="grid gap-4">
                            <label
                              className="grid min-w-0 gap-1.5 text-xs font-medium"
                              htmlFor="opening-count"
                            >
                              Opening cash (LKR)
                              <Input
                                id="opening-count"
                                inputMode="decimal"
                                placeholder="e.g. 5000.00"
                                aria-invalid={Boolean(errors.counted_cash)}
                                aria-describedby={
                                  errors.counted_cash
                                    ? "opening-count-error"
                                    : undefined
                                }
                                {...register("counted_cash")}
                              />
                            </label>
                            <label
                              className="grid min-w-0 gap-1.5 text-xs font-medium"
                              htmlFor="opening-notes"
                            >
                              Handover note (optional)
                              <Input
                                id="opening-notes"
                                placeholder="Anything to note about the opening?"
                                aria-invalid={Boolean(errors.notes)}
                                {...register("notes")}
                              />
                            </label>
                            <Button
                              type="submit"
                              variant="primary"
                              className="min-h-11"
                              disabled={
                                submit.isPending ||
                                date > colomboBusinessDate() ||
                                !source ||
                                (funded &&
                                  (accounts.isPending || accounts.isError))
                              }
                            >
                              {submit.isPending
                                ? "Saving opening..."
                                : "Save opening cash"}
                            </Button>
                          </div>
                          {sourceError && (
                            <p role="alert" className="text-sm text-red-700">
                              {sourceError}
                            </p>
                          )}
                          {submit.error && (
                            <p role="alert" className="text-sm text-red-700">
                              {submit.error.message}
                            </p>
                          )}
                          {errors.counted_cash && (
                            <p
                              id="opening-count-error"
                              role="alert"
                              className="text-xs text-red-700"
                            >
                              {errors.counted_cash.message}
                            </p>
                          )}
                          {errors.notes && (
                            <p role="alert" className="text-xs text-red-700">
                              {errors.notes.message}
                            </p>
                          )}
                        </form>
                      </BranchDialog>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-[#61756a]">
                    {access.canWrite
                      ? "Ask a cashier or accountant to record the opening cash."
                      : getWorkspaceAccessMessage(access)}
                  </p>
                )}
              </>
            )}
          </>
        )
      )}
      {submit.error && (
        <p role="alert" className="text-sm text-red-700">
          {submit.error.message}
        </p>
      )}
    </Card>
  );
}
