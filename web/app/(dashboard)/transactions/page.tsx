"use client";

import { Plus } from "lucide-react";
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
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <div>
        <strong>{bookLabel(book)} · Posted journal lines</strong>
        <p>
          {from} – {to}
        </p>
      </div>
      {report.isPending ? (
        <span role="status">Loading totals…</span>
      ) : !totals ? (
        <span>Totals unavailable</span>
      ) : (
        <dl className="flex flex-wrap gap-4 tabular-nums">
          <div>
            <dt>Debits</dt>
            <dd className="font-semibold">{financialValue(totals.inflows)}</dd>
          </div>
          <div>
            <dt>Credits</dt>
            <dd className="font-semibold">{financialValue(totals.outflows)}</dd>
          </div>
        </dl>
      )}
    </Card>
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
    permitted && user?.permissions?.some((p) => p === "reports:view" || p === "journal:write");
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
      {book && book !== "sales" && user?.permissions?.includes("reports:view") && <BookSummary book={book} />}
      <Card className="min-w-0 space-y-4">
        <div className="grid min-w-0 items-end gap-3 @2xl/register:grid-cols-[minmax(0,1fr)_12rem_auto]">
          <label className="grid min-w-0 gap-1 text-sm">
            Search transactions
            <Input
              type="search"
              className="min-h-11 min-w-0"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Reference or description"
            />
          </label>
          <div className="min-w-0 space-y-1 text-sm">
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
          <Button variant="ghost" className="min-h-11" disabled={!filtered && !search} onClick={clear}>
            Clear filters
          </Button>
        </div>
        {query.isPending || updating || correcting ? (
          <p role="status" className="py-8">
            Loading transactions…
          </p>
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
