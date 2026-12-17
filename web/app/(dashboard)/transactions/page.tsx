"use client";

import { ArrowDownLeft, ArrowUpRight, Plus, Search, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  draftNoticeKey,
  reportRange,
  financialValue,
  books,
  selectedBook,
  writableBooks,
  bookLabel,
  type Book,
} from "@/features/workspace/branch-books";
import {
  usePostedBookFlow,
  useSubmitWorkspaceJournalMutation,
  useWorkspaceSubscription,
  useWorkspaceTransactions,
} from "@/hooks/use-workspace-queries";
import { Button, Card, EmptyState, Input, LoadError, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { CashBookDailySummary } from "@/components/branch/cash-book-daily-summary";
import { TransactionRecords } from "@/components/branch/transaction-records";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";
import { ApiError } from "@/lib/api/http";

const statuses = [
  { value: "", label: "All statuses" },
  { value: "draft", label: "Draft" },
  { value: "pending_approval", label: "Pending approval" },
  { value: "approved", label: "Approved" },
  { value: "posted", label: "Posted" },
  { value: "cancelled", label: "Cancelled" },
];

export default function TransactionsPage() {
  const params = useSearchParams();
  const { user } = useWorkspaceSession();
  const book = selectedBook(user?.role, params.get("book"));
  return (
    <Register
      key={[user?.tenant_id, user?.id, params.toString()].join(":")}
      book={book}
      initialSearch={params.get("search") ?? ""}
      initialStatus={statuses.find((s) => s.value === params.get("status"))?.value ?? ""}
    />
  );
}

function BookSummary({ book }: { book: Book }) {
  const { user, accessToken } = useWorkspaceSession();
  const { from, to } = reportRange("This month");
  const report = usePostedBookFlow(accessToken, user?.tenant_id + ":" + user?.id, from, to);
  const totals = report.data?.books?.find((item) => item.book_type === book);
  if (report.isError) return <LoadError resource="posted book totals" retry={() => void report.refetch()} variant="workspace" />;

  const inflows = totals ? financialValue(totals.inflows) : "LKR 0.00";
  const outflows = totals ? financialValue(totals.outflows) : "LKR 0.00";
  const net = totals ? financialValue(totals.net_flow) : "LKR 0.00";

  return (
    <section
      aria-label={`${bookLabel(book)} posted summary`}
      className="grid grid-cols-1 gap-4 sm:grid-cols-3"
    >
      <Card className="flex items-start justify-between gap-3 p-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
            Debits / Inflows
          </p>
          <p className="font-mono text-lg font-bold tabular-nums text-[#16261e]">
            {report.isPending ? "Loading…" : inflows}
          </p>
          <p className="text-[11px] text-[#7c8982]">{bookLabel(book)} · Posted</p>
        </div>
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
          <ArrowDownLeft className="h-4 w-4" />
        </div>
      </Card>

      <Card className="flex items-start justify-between gap-3 p-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
            Credits / Outflows
          </p>
          <p className="font-mono text-lg font-bold tabular-nums text-[#16261e]">
            {report.isPending ? "Loading…" : outflows}
          </p>
          <p className="text-[11px] text-[#7c8982]">{bookLabel(book)} · Posted</p>
        </div>
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#fef3c7] text-[#d97706]">
          <ArrowUpRight className="h-4 w-4" />
        </div>
      </Card>

      <Card className="flex items-start justify-between gap-3 p-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
            Net movement
          </p>
          <p className="font-mono text-lg font-bold tabular-nums text-[#056b4b]">
            {report.isPending ? "Loading…" : net}
          </p>
          <p className="text-[11px] text-[#7c8982]">
            {from} – {to}
          </p>
        </div>
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#e9f0ec] text-[#16261e]">
          <Wallet className="h-4 w-4" />
        </div>
      </Card>
    </section>
  );
}

function Register({
  book,
  initialSearch,
  initialStatus,
}: {
  book: Book | "";
  initialSearch: string;
  initialStatus: string;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const { accessToken, user, tenant } = useWorkspaceSession();
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const message = getWorkspaceAccessMessage(access);
  const allowed = writableBooks(user);
  const permitted = access.canWrite && allowed.some((item) => !book || item.value === book);
  const canRecord =
    permitted &&
    user?.permissions?.some(
      (p) =>
        p === "reports:view" ||
        p === "journal:write" ||
        p === "cashbook:write" ||
        p === "sales:write" ||
        p === "petty_cash:manage" ||
        p === "bank:reconcile",
    );
  const submit = useSubmitWorkspaceJournalMutation(accessToken);
  const canSubmit = access.canUseApprovalWorkflow && user?.permissions?.includes("journal:write");
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    const key = draftNoticeKey(user, book);
    if (client.getQueryData(key)) {
      client.removeQueries({ queryKey: key, exact: true });
      setFeedback("Draft recorded in " + bookLabel(book) + ".");
    }
  }, [client, user, book]);
  const [search, setSearch] = useState(initialSearch);
  const [filters, setFilters] = useState({ search: initialSearch.trim(), status: initialStatus, offset: 0 });
  const updating = search.trim() !== filters.search;
  useEffect(() => {
    if (!updating) return;
    const timer = setTimeout(
      () => setFilters((prev) => ({ ...prev, search: search.trim(), offset: 0 })),
      300,
    );
    return () => clearTimeout(timer);
  }, [updating, search]);

  const query = useWorkspaceTransactions(
    accessToken,
    {
      limit: 25,
      ...filters,
      book: book || undefined,
    },
    tenant?.id + ":" + user?.id,
  );
  const meta = query.data?.pagination;
  const entries = query.data?.transactions ?? [];
  const lastOffset =
    meta && meta.limit > 0 ? Math.max(0, Math.ceil(meta.total / meta.limit) - 1) * meta.limit : undefined;
  const correcting = lastOffset !== undefined && filters.offset > lastOffset;
  useEffect(() => {
    if (correcting && lastOffset !== undefined) setFilters((prev) => ({ ...prev, offset: lastOffset }));
  }, [correcting, lastOffset]);

  function clear() {
    setSearch("");
    setFilters({ search: "", status: "", offset: 0 });
    if (initialSearch || initialStatus)
      router.replace(book ? "/transactions?book=" + book : "/transactions", { scroll: false });
  }
  function switchBook(value: string) {
    const params = new URLSearchParams();
    if (value) params.set("book", value);
    if (search.trim()) params.set("search", search.trim());
    if (filters.status) params.set("status", filters.status);
    router.replace("/transactions" + (params.size ? "?" + params : ""), { scroll: false });
  }
  async function send(id: string) {
    if (submit.isPending) return;
    setFeedback("");
    try {
      await submit.mutateAsync(id);
      setFeedback("Submitted for approval.");
      await client.invalidateQueries({ queryKey: ["workspace", "transactions"] });
    } catch (error) {
      setFeedback(
        error instanceof ApiError && [402, 403].includes(error.status)
          ? "Submission is restricted by your access or plan."
          : "Could not submit for approval. Check the draft and retry.",
      );
    }
  }
  const filtered = Boolean(filters.search || filters.status);
  const label = book ? bookLabel(book) : "All books";
  const showActions = canSubmit && entries.some((entry) => entry.state === "draft" && entry.journal_entry_id);
  return (
    <div className="@container/register mx-auto min-w-0 max-w-screen-2xl space-y-4 [overflow-wrap:anywhere]">
      <PageHeader
        title="Transactions"
        subtitle={[tenant?.name, label].filter(Boolean).join(" · ")}
        actions={
          canRecord && (
            <Button
              className="min-h-11"
              variant="primary"
              onClick={() => router.push("/transactions/new" + (book ? "?book=" + book : ""))}
            >
              <Plus size={16} /> Record transaction
            </Button>
          )
        }
      />
      {permitted && !canRecord && (
        <p role="status" className="text-sm">
          Recording drafts requires account list access. Contact your branch administrator.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {feedback && <Card role="status">{feedback}</Card>}
      {!selectedBook(user?.role) && (
        <div
          role="group"
          aria-label="Accounting book"
          className="grid grid-cols-2 gap-2 @lg/register:flex @lg/register:flex-wrap [&>button:first-child]:col-span-2"
        >
          {[{ value: "", label: "All books" }, ...books].map((tab) => (
            <Button
              key={tab.value}
              variant={book === tab.value ? "primary" : "secondary"}
              size="sm"
              aria-pressed={book === tab.value}
              className="min-h-11"
              onClick={() => switchBook(tab.value)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
      )}
      {book === "cash" ? <CashBookDailySummary /> : book && book !== "sales" && user?.permissions?.includes("reports:view") ? <BookSummary book={book} /> : null}
      <Card className="min-w-0 space-y-4">
        <div className="grid min-w-0 items-end gap-3 @2xl/register:grid-cols-[minmax(0,1fr)_12rem_auto]">
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-[#4a5c53]">
            Search transactions
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
              <Input
                type="search"
                className="min-h-11 min-w-0 pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Reference or description..."
              />
            </div>
          </label>
          <div className="min-w-0 space-y-1.5 text-xs font-semibold text-[#4a5c53]">
            Status
            <CustomSelect
              variant="form"
              className="[&_button]:min-h-11 [&_.bk-select-menu]:min-w-full!"
              ariaLabel="Transaction status"
              value={filters.status}
              options={statuses}
              onChange={(status) => setFilters((prev) => ({ ...prev, status, offset: 0 }))}
            />
          </div>
          {(filtered || search) && (
            <Button variant="ghost" className="min-h-11" onClick={clear}>
              Clear filters
            </Button>
          )}
        </div>
        {query.isPending || updating || correcting ? (
          <div role="status" aria-label="Loading transactions" className="space-y-2.5 py-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-11 w-full animate-pulse rounded-xl bg-[#edf3ef]"
              />
            ))}
          </div>
        ) : query.isError ? (
          query.error instanceof ApiError && query.error.status === 403 ? (
            <p role="alert">You do not have access to this register.</p>
          ) : (
            <LoadError resource="transactions" retry={() => void query.refetch()} variant="workspace" />
          )
        ) : !entries.length ? (
          <EmptyState
            variant="workspace"
            title={filtered ? "No matching transactions" : "No transactions yet"}
            description={
              filtered
                ? "Change the search or status to find a transaction."
                : "Record your first transaction to start tracking financial activity for this branch."
            }
            action={
              filtered ? (
                <Button onClick={clear}>Clear filters</Button>
              ) : canRecord ? (
                <Button
                  variant="primary"
                  onClick={() => router.push("/transactions/new" + (book ? "?book=" + book : ""))}
                >
                  <Plus size={16} /> Record transaction
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <h2 className="font-semibold" aria-live="polite">
              {label} ·{" "}
              {meta ? meta.total + (filtered ? " matching" : "") + " transactions" : "Latest transactions"}
            </h2>
            <TransactionRecords
              entries={entries}
              action={
                showActions
                  ? (entry) => {
                      const id = entry.journal_entry_id;
                      return entry.state === "draft" && id ? (
                        <Button
                          variant="primary"
                          size="sm"
                          className="h-auto! min-h-11"
                          disabled={submit.isPending}
                          aria-label={"Submit for approval " + (entry.reference || entry.id.slice(0, 8))}
                          onClick={() => void send(id)}
                        >
                          {submit.isPending && submit.variables === id
                            ? "Submitting…"
                            : "Submit for approval"}
                        </Button>
                      ) : null;
                    }
                  : undefined
              }
            />
            {meta && meta.total > meta.limit && (
              <nav
                aria-label="Transaction pages"
                className="flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <span>
                  {meta.offset + 1}–{meta.offset + entries.length} of {meta.total}
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="min-h-11"
                    disabled={!meta.offset}
                    onClick={() => setFilters({ ...filters, offset: Math.max(0, meta.offset - meta.limit) })}
                  >
                    Previous
                  </Button>
                  <Button
                    className="min-h-11"
                    disabled={meta.offset + meta.limit >= meta.total}
                    onClick={() => setFilters({ ...filters, offset: meta.offset + meta.limit })}
                  >
                    Next
                  </Button>
                </div>
              </nav>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
