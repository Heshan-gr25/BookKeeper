import { useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, BookOpen, FileText, Wallet, type LucideIcon } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { usePendingJournalCount, usePostedBookFlow } from "@/hooks/use-workspace-queries";
import {
  formatDashboardDate,
  canUseAction,
  type ActivityItem,
  type ActionKind,
  type WorkflowAction,
  type UserRole,
} from "@/features/workspace/dashboard-config";
import {
  financialValue,
  reportRange,
  writableBooks,
  selectedBook,
  bookLabel,
} from "@/features/workspace/branch-books";
import { Button, Card, EmptyState, Input, LoadError } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import type { WorkspaceAccountItem, WorkspaceTransactionItem } from "@/lib/api/types";
import type { CashFlowReport } from "@/lib/api/workspace";
import { TransactionRecords } from "./transaction-records";

export interface OverviewData {
  scope: string;
  accounts?: WorkspaceAccountItem[];
  transactions?: WorkspaceTransactionItem[];
  invoiceCount?: number;
  issuedCount?: number;
  transactionCount?: number;
}

function Metric({
  icon: Icon,
  tone,
  label,
  value,
  note,
  valueStatus,
}: {
  icon: LucideIcon;
  tone: string;
  label: string;
  value: string;
  note: string;
  valueStatus?: "loading" | "unavailable";
}) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <span className={"metric-icon " + tone}>
          <Icon size={18} />
        </span>
      </div>
      <span className="metric-label">{label}</span>
      {valueStatus ? (
        <div className="mt-1 flex min-w-0 flex-col gap-0.5" role={valueStatus === "loading" ? "status" : undefined}>
          <span className="text-sm font-semibold leading-5 text-[#829089]">
            {value}
          </span>
          <span className="text-[11px] leading-4 text-[#829089]">
            {valueStatus === "loading"
              ? "Fetching the latest figure."
              : "No figure available for this metric."}
          </span>
        </div>
      ) : (
        <strong className="metric-amount tabular-nums">{value}</strong>
      )}
      <div className="metric-change">{note}</div>
    </article>
  );
}

function PostedJournalChart({ report }: { report?: CashFlowReport }) {
  if (
    !report ||
    !Array.isArray(report.books) ||
    !report.books.length ||
    report.books.some((line) => [line.inflows, line.outflows].some((value) => !/^\d+(\.\d+)?$/.test(value)))
  ) {
    return <p>Book totals unavailable.</p>;
  }
  // Only the drawing coordinates use numbers. Labels always use the API decimal strings.
  const max = Math.max(0, ...report.books.flatMap((line) => [Number(line.inflows), Number(line.outflows)]));
  if (!max) return <p className="py-3">No posted journal amounts in this period.</p>;
  return (
    <div className="space-y-4 text-sm">
      <div className="chart-legend flex-wrap! mb-3!">
        <span>
          <i className="legend-income" /> Debits
        </span>
        <span>
          <i className="legend-expense" /> Credits
        </span>
      </div>
      {report.books.map((line) => (
        <section key={line.book_type} className="space-y-2">
          <h3 className="font-semibold">{line.book_name || bookLabel(line.book_type)}</h3>
          {[line.inflows, line.outflows].map((value, index) => (
            <div key={index ? "credit" : "debit"}>
              <div className="flex flex-wrap justify-between gap-1 text-xs">
                <span>{index ? "Credits" : "Debits"}</span>
                <strong className="tabular-nums">{financialValue(value)}</strong>
              </div>
              <svg
                aria-hidden="true"
                className={index ? "expenses-line" : "income-line"}
                width="100%"
                height="8"
                viewBox="0 0 100 8"
                preserveAspectRatio="none"
              >
                <polyline strokeWidth="6" points={"0,4 " + (Number(value) / max) * 100 + ",4"} />
              </svg>
            </div>
          ))}
        </section>
      ))}
      <p className="text-xs">Posted journal lines by book. Both sides of each entry are included.</p>
    </div>
  );
}

function Recent({ entries, open }: { entries: WorkspaceTransactionItem[]; open: () => void }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All activity");
  const query = search.trim().toLowerCase();
  const rows = entries.filter(
    (entry) =>
      [entry.reference, entry.description, entry.book_type.replaceAll("_", " ")]
        .join(" ")
        .toLowerCase()
        .includes(query) &&
      (status === "All activity" ||
        (status === "Posted"
          ? entry.state === "posted"
          : ["draft", "pending_approval"].includes(entry.state))),
  );
  return (
    <Card className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Recent activity</h2>
        <Button onClick={open}>Open register</Button>
      </div>
      {entries.length > 0 && (
        <div className="grid gap-3 @2xl/overview:grid-cols-[1fr_13rem]">
          <Input
            type="search"
            aria-label="Search recent transactions"
            placeholder="Search recent activity"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <CustomSelect
            variant="form"
            ariaLabel="Recent activity status"
            value={status}
            onChange={setStatus}
            options={["All activity", "Posted", "Needs attention"]}
          />
        </div>
      )}
      {rows.length ? (
        <>
          <p className="text-xs">
            Showing {Math.min(rows.length, 5)} of {entries.length} recent transactions
          </p>
          <TransactionRecords entries={rows.slice(0, 5)} />
        </>
      ) : entries.length ? (
        <EmptyState
          variant="workspace"
          title="No matching recent activity"
          action={
            <Button
              onClick={() => {
                setSearch("");
                setStatus("All activity");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <EmptyState variant="workspace" title="No transactions yet" />
      )}
    </Card>
  );
}

export function BranchOverview({
  role,
  loading,
  data,
  previews,
  writable,
  navigate,
  workflow,
  retry,
}: {
  role: UserRole;
  loading: boolean;
  data?: OverviewData;
  previews: ActivityItem[];
  writable: boolean;
  navigate: (page: string) => void;
  workflow: (action: WorkflowAction | ActionKind) => void;
  retry: () => void;
}) {
  const { user, tenant, accessToken } = useWorkspaceSession();
  const router = useRouter();
  const [period, setPeriod] = useState("Last 6 months");
  const { from, to } = reportRange(period);
  const scope = user?.tenant_id + ":" + user?.id;
  const can = (permission: string) => user?.permissions?.includes(permission);
  const reports = can("reports:view");
  const accounts = reports || can("journal:write");
  const sales = accounts || can("sales:write");
  const approvals = can("journal:approve") && ["Accountant", "Branch Admin"].includes(role);
  const pending = usePendingJournalCount(approvals ? accessToken : null, scope);
  const flow = usePostedBookFlow(reports ? accessToken : null, scope, from, to);
  const snapshot = data?.scope === scope ? data : undefined;
  const book = selectedBook(user?.role);
  const register = book ? "/transactions?book=" + book : "/transactions";
  const canRecord = writable && accounts && writableBooks(user).length > 0;
  const open = () => router.push(register);
  const count = (value?: number) =>
    loading ? "Loading…" : (value?.toLocaleString("en-LK") ?? "Data unavailable");
  const unavailable = loading ? "Loading…" : "Data unavailable";
  const cash = { label: "Cash & bank", note: "Current balance", icon: Wallet, tone: "mint" };
  const petty = { label: "Petty cash", note: "Current balance", icon: Activity, tone: "rose" };
  const receivables = {
    label: "Outstanding invoices",
    note: "Open receivables",
    icon: FileText,
    tone: "lavender",
  };
  const billed = { label: "Sales total", note: "Billed sales", icon: BookOpen, tone: "peach" };
  const metrics =
    role === "Cashier"
      ? [
          { ...cash, label: "Cash on hand" },
          { label: "Receipts", note: "Cash collected", icon: BookOpen, tone: "lavender" },
          petty,
          { label: "Cash closing", note: "Register status", icon: Activity, tone: "peach" },
        ]
      : role === "Salesperson"
        ? [
            billed,
            receivables,
            { label: "Payments received", note: "Invoice collections", icon: Wallet, tone: "mint" },
            {
              label: "Invoices",
              note: "Issued · All dates",
              icon: Activity,
              tone: "rose",
              value: snapshot ? count(snapshot.issuedCount) : unavailable,
            },
          ]
        : [
            { ...cash, value: unavailable },
            {
              ...receivables,
              value: snapshot ? count(snapshot.invoiceCount) : unavailable,
            },
            {
              ...billed,
              value: snapshot ? count(snapshot.transactionCount) : unavailable,
              label: "Recorded transactions",
              note: "All books · All dates",
            },
            { ...petty, value: unavailable },
          ];
  const assets = snapshot?.accounts?.filter((item) => item.type.toLowerCase() === "asset");
  const preview = (action: WorkflowAction | ActionKind, label: string, permission: string) =>
    writable &&
    can(permission) &&
    canUseAction(role, action) && (
      <button
        type="button"
        className="quick-action min-h-11! whitespace-normal!"
        onClick={(event) => {
          event.currentTarget.focus();
          workflow(action);
        }}
      >
        {label} (preview)
      </button>
    );

  return (
    <div className="@container/overview mx-auto grid min-w-0 max-w-screen-2xl grid-cols-1 gap-4 [overflow-wrap:anywhere]">
      <section className="page-heading flex-wrap! gap-3! mb-0!">
        <div className="min-w-0">
          <div className="eyebrow flex-wrap!">{formatDashboardDate()}</div>
          <h1>Branch overview</h1>
          <p>
            {tenant?.name} · {role}
          </p>
        </div>
        {canRecord ? (
          <Button
            variant="primary"
            className="min-h-11"
            onClick={() => router.push("/transactions/new" + (book ? "?book=" + book : ""))}
          >
            Record transaction
          </Button>
        ) : (
          <Button variant="primary" className="min-h-11" onClick={open}>
            Open {book ? bookLabel(book) : "register"}
          </Button>
        )}
      </section>
      <section
        aria-label="Branch summary"
        className="grid grid-cols-1 gap-4 @lg/overview:grid-cols-2 @4xl/overview:grid-cols-4"
      >
        {metrics.map((metric) => {
          const value = "value" in metric ? metric.value : unavailable;
          const valueStatus =
            value === "Data unavailable"
              ? "unavailable"
              : value === "Loading…"
                ? "loading"
                : undefined;
          return (
            <Metric
              key={metric.label}
              {...metric}
              value={value}
              valueStatus={valueStatus}
            />
          );
        })}
      </section>
      <div className="flex flex-wrap gap-4 text-xs text-[#6b7d73]">
        <span>
          {book ? bookLabel(book) : "Transactions"} · {snapshot ? count(snapshot.transactionCount) : unavailable} across all dates
        </span>
        {sales && <span>Invoices · {snapshot ? count(snapshot.invoiceCount) : unavailable} across all dates and statuses</span>}
      </div>
      {approvals &&
        (pending.isError ? (
          <LoadError resource="pending journal count" retry={() => void pending.refetch()} variant="workspace" />
        ) : (
          <Card className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div>
              <strong>
                Journals pending approval ·{" "}
                {pending.isPending ? "Loading…" : (pending.data?.pagination?.total ?? "Unavailable")}
              </strong>
              <p className="mt-1 text-xs text-[#6b7d73]">
                {pending.data?.pagination?.total === 0
                  ? "You’re all caught up."
                  : "Review entries before they are posted to the ledger."}
              </p>
            </div>
            <Button onClick={() => navigate("Approval queue")}>Approval queue</Button>
          </Card>
        ))}
      {role !== "Viewer" && (
        <section
          aria-label="Quick actions"
          className="grid grid-cols-1 gap-2 @lg/overview:flex @lg/overview:flex-wrap"
        >
          {preview("invoice", "New invoice", "sales:write")}
          {preview("cash-sale", "Record sale", "cashbook:write")}
          {preview("expense", "Add expense", "journal:write")}
          {role === "Cashier" && (
            <>
              {preview("cash-receipt", "Record receipt", "cashbook:write")}
              {preview("cash-payment", "Record payment", "cashbook:write")}
            </>
          )}
          {role === "Salesperson" && (
            <>
              {preview("credit-sale", "Record sale", "sales:write")}
              <Button onClick={() => navigate("Customers")}>Customers</Button>
            </>
          )}
          {role === "Accountant" && (
            <>
              {preview("journal-entry", "Create journal entry", "journal:write")}
              {can("journal:write") && (
                <Button onClick={() => navigate("Journal entries")}>Journal queue</Button>
              )}
              {can("bank:reconcile") && (
                <Button onClick={() => navigate("Bank reconciliation")}>Reconcile bank</Button>
              )}
            </>
          )}
          {reports && <Button onClick={() => navigate("Reports")}>View reports</Button>}
        </section>
      )}
      {accounts && (
        <section className="grid min-w-0 grid-cols-1 gap-4 @2xl/overview:grid-cols-2">
          {reports && (
            <Card className="min-w-0 space-y-4">
              <h2 className="font-semibold">Cash flow</h2>
              <p className="text-sm">
                This report includes all journal entries, so it can't show cash received or paid by itself.
              </p>
              <h3 className="font-semibold">Posted journal amounts by book</h3>
              <CustomSelect
                ariaLabel="Reporting period"
                className="w-full! [&_.bk-select-trigger]:min-h-11 [&_.bk-select-trigger]:w-full [&_.bk-select-menu]:min-w-full!"
                value={period}
                options={["This month", "Last 6 months", "Last 12 months", "This year"]}
                onChange={setPeriod}
              />
              <p className="text-xs">
                {from} – {to}
              </p>
              {flow.isPending ? (
                <p role="status">Loading posted amounts…</p>
              ) : flow.isError ? (
                <LoadError resource="posted amounts" retry={() => void flow.refetch()} variant="workspace" />
              ) : (
                <PostedJournalChart report={flow.data} />
              )}
            </Card>
          )}
          <Card className="min-w-0 space-y-4">
            <h2 className="font-semibold">Asset accounts · Opening balances</h2>
            {loading ? (
              <p role="status">Loading accounts…</p>
            ) : !assets ? (
              <LoadError resource="accounts" retry={retry} variant="workspace" />
            ) : !assets.length ? (
              <p>No asset accounts in the current account list.</p>
            ) : (
              <dl className="space-y-4 text-sm">
                {assets.slice(0, 4).map((account) => (
                  <div key={account.id} className="flex flex-wrap items-baseline justify-between gap-2">
                    <dt>
                      {account.code} · {account.name}
                    </dt>
                    <dd className="font-semibold tabular-nums">{financialValue(account.opening_balance)}</dd>
                  </div>
                ))}
              </dl>
            )}
            <Button onClick={() => navigate("Chart of accounts")}>View all accounts</Button>
            {snapshot?.accounts?.length === 0 && preview("chart-account", "Add account", "accounts:manage")}
          </Card>
        </section>
      )}
      {previews.length > 0 && (
        <Card className="min-w-0 space-y-3">
          <h2 className="font-semibold">Preview activity</h2>
          <p className="text-sm">Only in this browser view. These items have not been saved or posted.</p>
          <ul className="space-y-3 text-sm">
            {previews.map((item, index) => (
              <li key={item.id + index} className="flex flex-wrap justify-between gap-2">
                <div>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                </div>
                <span className="tabular-nums">Preview · {financialValue(String(item.amount))}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {loading ? (
        <Card role="status">Loading recent activity…</Card>
      ) : snapshot?.transactions ? (
        <Recent key={scope} entries={snapshot.transactions} open={open} />
      ) : (
        <LoadError resource="recent activity" retry={retry} variant="workspace" />
      )}
    </div>
  );
}
