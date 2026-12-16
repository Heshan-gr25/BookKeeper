"use client";

import { Download, Printer } from "lucide-react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  getBalanceSheetReport,
  getCashFlowReport,
  getProfitAndLossReport,
  getTrialBalanceReport,
  type ReportAccountLine,
} from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { financialValue } from "@/features/workspace/branch-books";
import { reportPeriod, csvLabel } from "@/features/workspace/report-display";

type ReportTab = "trial-balance" | "pnl" | "balance-sheet" | "cash-flow";

function SectionTable({
  title,
  rows,
}: {
  title: string;
  rows: ReportAccountLine[];
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-wider text-[#6b7d73]">
        {title}
      </h3>
      <div
        tabIndex={0}
        role="region"
        aria-label={title}
        className="min-w-0 overflow-x-auto rounded-xl border border-[#e8eeea]"
      >
        <table className="w-full min-w-[22rem] text-left text-sm">
          <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
            <tr>
              <th className="px-4 py-2.5">Code</th>
              <th className="px-4 py-2.5">Account</th>
              <th className="px-4 py-2.5 text-right">Balance (LKR)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eef3f0]">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={3}
                  className="px-4 py-4 text-center text-xs text-[#6b7d73]"
                >
                  No posted activity
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.account_id}>
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#16261e]">
                    {r.code}
                  </td>
                  <td className="px-4 py-2.5 text-[#16261e]">{r.name}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs text-[#16261e]">
                    {financialValue(r.balance)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const { accessToken } = useWorkspaceSession();
  const [tab, setTab] = useState<ReportTab>("trial-balance");
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-01-01`;
  });
  const [toDate, setToDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );

  const tbQuery = useQuery({
    queryKey: ["workspace", "reports", "trial-balance", toDate],
    queryFn: () => getTrialBalanceReport(accessToken!, toDate),
    enabled: Boolean(accessToken) && tab === "trial-balance",
  });

  const pnlQuery = useQuery({
    queryKey: ["workspace", "reports", "pnl", fromDate, toDate],
    queryFn: () => getProfitAndLossReport(accessToken!, fromDate, toDate),
    enabled: Boolean(accessToken) && tab === "pnl",
  });

  const bsQuery = useQuery({
    queryKey: ["workspace", "reports", "balance-sheet", toDate],
    queryFn: () => getBalanceSheetReport(accessToken!, toDate),
    enabled: Boolean(accessToken) && tab === "balance-sheet",
  });

  const cfQuery = useQuery({
    queryKey: ["workspace", "reports", "cash-flow", fromDate, toDate],
    queryFn: () => getCashFlowReport(accessToken!, fromDate, toDate),
    enabled: Boolean(accessToken) && tab === "cash-flow",
  });

  const current = {
    "trial-balance": tbQuery,
    pnl: pnlQuery,
    "balance-sheet": bsQuery,
    "cash-flow": cfQuery,
  }[tab];
  const title = {
    "trial-balance": "Trial balance",
    pnl: "Profit & loss",
    "balance-sheet": "Balance sheet",
    "cash-flow": "Cash flow",
  }[tab];
  const unavailable = current.isError || !current.data;
  const exportCSV = () => {
    let csv = "";
    if (tab === "trial-balance" && tbQuery.data) {
      csv =
        "Code,Account,Type,Debits,Credits,Balance\n" +
        (tbQuery.data.lines ?? [])
          .map(
            (l) =>
              `${l.code},${csvLabel(l.name)},${l.type},${l.debit_total},${l.credit_total},${l.balance}`,
          )
          .join("\n");
    } else if (tab === "pnl" && pnlQuery.data) {
      const all = [
        ...(pnlQuery.data.income ?? []),
        ...(pnlQuery.data.cogs ?? []),
        ...(pnlQuery.data.expenses ?? []),
      ];
      csv =
        "Code,Account,Type,Balance\n" +
        all
          .map((l) => `${l.code},${csvLabel(l.name)},${l.type},${l.balance}`)
          .join("\n");
    } else if (tab === "balance-sheet" && bsQuery.data) {
      const all = [
        ...(bsQuery.data.assets ?? []),
        ...(bsQuery.data.liabilities ?? []),
        ...(bsQuery.data.equity ?? []),
      ];
      csv =
        "Code,Account,Type,Balance\n" +
        all
          .map((l) => `${l.code},${csvLabel(l.name)},${l.type},${l.balance}`)
          .join("\n");
    } else if (tab === "cash-flow" && cfQuery.data) {
      csv =
        "Book,Inflows,Outflows,NetFlow\n" +
        (cfQuery.data.books ?? [])
          .map(
            (b) =>
              `${csvLabel(b.book_name)},${b.inflows},${b.outflows},${b.net_flow}`,
          )
          .join("\n");
    }
    if (!csv) return;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tab}-${toDate}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5 [overflow-wrap:anywhere] [&_td.text-right]:whitespace-nowrap [&_td.text-right]:tabular-nums [&_th]:whitespace-nowrap print:[&_table]:min-w-0 print:[&_th]:whitespace-normal print:[&_td]:px-1 print:[&_th]:px-1 print:[&_td.text-right]:whitespace-normal">
      <PageHeader
        title="Financial reports"
        subtitle="Review branch reports and export the selected report as CSV."
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button
              disabled={unavailable}
              variant="secondary"
              onClick={exportCSV}
            >
              <Download className="mr-1.5 h-4 w-4" />
              Export CSV
            </Button>
            <Button
              disabled={unavailable}
              variant="secondary"
              onClick={() => window.print()}
            >
              <Printer className="mr-1.5 h-4 w-4" />
              Print
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["trial-balance", "Trial Balance"],
              ["pnl", "Profit & Loss"],
              ["balance-sheet", "Balance Sheet"],
              ["cash-flow", "Cash Flow"],
            ] as [ReportTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === tab}
              onClick={() => setTab(id)}
              className={`min-h-11 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === id
                  ? "bg-[#07865e] text-white"
                  : "border border-[#e2eae5] bg-white text-[#4a5c53] hover:bg-[#f5f8f6]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(tab === "pnl" || tab === "cash-flow") && (
            <>
              <span className="font-medium text-[#6b7d73]">From</span>
              <Input
                type="date"
                aria-label="From"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-[150px] max-w-full min-h-11"
              />
            </>
          )}
          <span className="font-medium text-[#6b7d73]">
            {tab === "pnl" || tab === "cash-flow" ? "To" : "As of"}
          </span>
          <Input
            type="date"
            aria-label={tab === "pnl" || tab === "cash-flow" ? "To" : "As of"}
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-[150px] max-w-full min-h-11"
          />
        </div>
      </div>

      <div className="space-y-1 text-sm">
        <h2 className="font-bold">{title}</h2>
        {current.data && !current.isError && (
          <p role="status">{reportPeriod(current.data)}</p>
        )}
        {tab === "cash-flow" && (
          <p>
            These figures include both sides of posted journals. Inflows and
            outflows cannot be verified as cash movements.
          </p>
        )}
        {(tab === "pnl" ||
          tab === "balance-sheet" ||
          tab === "trial-balance") && (
          <p>
            Period totals require verification against the ledger before use.
          </p>
        )}
      </div>
      {current.isError ? (
        <Card role="alert" className="space-y-2 text-sm">
          <p>
            Could not load {title}. {current.error?.message}
          </p>
          <Button variant="secondary" onClick={() => void current.refetch()}>
            Retry
          </Button>
        </Card>
      ) : current.isPending ? (
        <p role="status">Loading {title}…</p>
      ) : !current.data ? (
        <p role="status">Report unavailable.</p>
      ) : (
        <>
          {tab === "trial-balance" && (
            <Card className="space-y-4">
              {tbQuery.isLoading ? (
                <p className="text-sm text-[#6b7d73]">
                  Loading trial balance...
                </p>
              ) : tbQuery.data ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f5f8f6] px-4 py-3 text-xs">
                    <div className="flex flex-wrap gap-3">
                      <div>
                        <span className="text-[#6b7d73]">Total Debits: </span>
                        <span className="font-mono font-bold text-[#16261e]">
                          {financialValue(tbQuery.data.total_debits)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6b7d73]">Total Credits: </span>
                        <span className="font-mono font-bold text-[#16261e]">
                          {financialValue(tbQuery.data.total_credits)}
                        </span>
                      </div>
                    </div>
                    <span>
                      {tbQuery.data.balanced ? "Balanced" : "Out of balance"}
                    </span>
                  </div>
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label={title}
                    className="min-w-0 overflow-x-auto rounded-xl border border-[#e8eeea]"
                  >
                    <table className="w-full min-w-[34rem] text-left text-sm">
                      <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                        <tr>
                          <th className="px-4 py-2.5">Code</th>
                          <th className="px-4 py-2.5">Account</th>
                          <th className="px-4 py-2.5">Type</th>
                          <th className="px-4 py-2.5 text-right">Debits</th>
                          <th className="px-4 py-2.5 text-right">Credits</th>
                          <th className="px-4 py-2.5 text-right">
                            Net Balance
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#eef3f0]">
                        {!tbQuery.data.lines?.length && (
                          <tr>
                            <td colSpan={6} className="py-4 text-center">
                              No account lines for this date.
                            </td>
                          </tr>
                        )}
                        {(tbQuery.data.lines ?? []).map((l) => (
                          <tr key={l.account_id}>
                            <td className="px-4 py-2.5 font-mono text-xs font-semibold">
                              {l.code}
                            </td>
                            <td className="px-4 py-2.5">{l.name}</td>
                            <td className="px-4 py-2.5 capitalize text-[#4a5c53]">
                              {l.type}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs">
                              {financialValue(l.debit_total)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs">
                              {financialValue(l.credit_total)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold">
                              {financialValue(l.balance)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </Card>
          )}

          {tab === "pnl" && (
            <Card className="space-y-5">
              {pnlQuery.isLoading ? (
                <p className="text-sm text-[#6b7d73]">
                  Loading profit & loss...
                </p>
              ) : pnlQuery.data ? (
                <>
                  <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
                    <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                      <p className="text-xs text-[#6b7d73]">Total Income</p>
                      <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                        {financialValue(pnlQuery.data.total_income)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                      <p className="text-xs text-[#6b7d73]">Gross Profit</p>
                      <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                        {financialValue(pnlQuery.data.gross_profit)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                      <p className="text-xs text-[#6b7d73]">Total Expenses</p>
                      <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                        {financialValue(pnlQuery.data.total_expenses)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#e9f6ef] p-3.5">
                      <p className="text-xs font-semibold text-[#056b4b]">
                        Net Profit
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-[#056b4b]">
                        {financialValue(pnlQuery.data.net_profit)}
                      </p>
                    </div>
                  </div>
                  <SectionTable
                    title="Income"
                    rows={pnlQuery.data.income ?? []}
                  />
                  <SectionTable
                    title="Cost of Goods Sold"
                    rows={pnlQuery.data.cogs ?? []}
                  />
                  <SectionTable
                    title="Operating Expenses"
                    rows={pnlQuery.data.expenses ?? []}
                  />
                </>
              ) : null}
            </Card>
          )}

          {tab === "balance-sheet" && (
            <Card className="space-y-5">
              {bsQuery.isLoading ? (
                <p className="text-sm text-[#6b7d73]">
                  Loading balance sheet...
                </p>
              ) : bsQuery.data ? (
                <>
                  <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
                    <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                      <p className="text-xs text-[#6b7d73]">Total Assets</p>
                      <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                        {financialValue(bsQuery.data.total_assets)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                      <p className="text-xs text-[#6b7d73]">
                        Total Liabilities
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                        {financialValue(bsQuery.data.total_liabilities)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                      <p className="text-xs text-[#6b7d73]">
                        Retained Earnings
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                        {financialValue(bsQuery.data.retained_earnings)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#e9f6ef] p-3.5">
                      <p className="text-xs font-semibold text-[#056b4b]">
                        Total Equity
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-[#056b4b]">
                        {financialValue(bsQuery.data.total_equity)}
                      </p>
                    </div>
                  </div>
                  <SectionTable
                    title="Assets"
                    rows={bsQuery.data.assets ?? []}
                  />
                  <SectionTable
                    title="Liabilities"
                    rows={bsQuery.data.liabilities ?? []}
                  />
                  <SectionTable
                    title="Equity"
                    rows={bsQuery.data.equity ?? []}
                  />
                </>
              ) : null}
            </Card>
          )}

          {tab === "cash-flow" && (
            <Card className="space-y-4">
              {cfQuery.isLoading ? (
                <p className="text-sm text-[#6b7d73]">Loading cash flow...</p>
              ) : cfQuery.data ? (
                <>
                  <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
                    <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                      <p className="text-xs text-[#6b7d73]">Total Inflows</p>
                      <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                        {financialValue(cfQuery.data.total_inflows)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                      <p className="text-xs text-[#6b7d73]">Total Outflows</p>
                      <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                        {financialValue(cfQuery.data.total_outflows)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#e9f6ef] p-3.5">
                      <p className="text-xs font-semibold text-[#056b4b]">
                        Net Cash Flow
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-[#056b4b]">
                        {financialValue(cfQuery.data.net_cash_flow)}
                      </p>
                    </div>
                  </div>
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label={title}
                    className="min-w-0 overflow-x-auto rounded-xl border border-[#e8eeea]"
                  >
                    <table className="w-full min-w-[34rem] text-left text-sm">
                      <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                        <tr>
                          <th className="px-4 py-2.5">Book</th>
                          <th className="px-4 py-2.5 text-right">
                            Inflows (LKR)
                          </th>
                          <th className="px-4 py-2.5 text-right">
                            Outflows (LKR)
                          </th>
                          <th className="px-4 py-2.5 text-right">
                            Net Flow (LKR)
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#eef3f0]">
                        {!cfQuery.data.books?.length && (
                          <tr>
                            <td colSpan={4} className="py-4 text-center">
                              No book activity for this period.
                            </td>
                          </tr>
                        )}
                        {(cfQuery.data.books ?? []).map((b) => (
                          <tr key={b.book_type}>
                            <td className="px-4 py-2.5 font-medium">
                              {b.book_name}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs">
                              {financialValue(b.inflows)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs">
                              {financialValue(b.outflows)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold">
                              {financialValue(b.net_flow)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
