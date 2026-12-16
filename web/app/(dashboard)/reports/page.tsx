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
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { formatLKR } from "@/components/admin/admin-types";

type ReportTab = "trial-balance" | "pnl" | "balance-sheet" | "cash-flow";

function SectionTable({ title, rows }: { title: string; rows: ReportAccountLine[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-wider text-[#6b7d73]">{title}</h3>
      <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
        <table className="w-full text-left text-sm">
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
                <td colSpan={3} className="px-4 py-4 text-center text-xs text-[#6b7d73]">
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
                    {formatLKR(r.balance)}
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
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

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

  const exportCSV = () => {
    let csv = "";
    if (tab === "trial-balance" && tbQuery.data) {
      csv =
        "Code,Account,Type,Debits,Credits,Balance\n" +
        tbQuery.data.lines
          .map((l) => `${l.code},"${l.name}",${l.type},${l.debit_total},${l.credit_total},${l.balance}`)
          .join("\n");
    } else if (tab === "pnl" && pnlQuery.data) {
      const all = [...pnlQuery.data.income, ...pnlQuery.data.cogs, ...pnlQuery.data.expenses];
      csv =
        "Code,Account,Type,Balance\n" +
        all.map((l) => `${l.code},"${l.name}",${l.type},${l.balance}`).join("\n");
    } else if (tab === "balance-sheet" && bsQuery.data) {
      const all = [...bsQuery.data.assets, ...bsQuery.data.liabilities, ...bsQuery.data.equity];
      csv =
        "Code,Account,Type,Balance\n" +
        all.map((l) => `${l.code},"${l.name}",${l.type},${l.balance}`).join("\n");
    } else if (tab === "cash-flow" && cfQuery.data) {
      csv =
        "Book,Inflows,Outflows,NetFlow\n" +
        cfQuery.data.books
          .map((b) => `"${b.book_name}",${b.inflows},${b.outflows},${b.net_flow}`)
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
    <div className="space-y-5">
      <PageHeader
        title="Financial reports"
        subtitle="Live branch statements derived strictly from posted general ledger entries."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={exportCSV}>
              <Download className="mr-1.5 h-4 w-4" />
              Export CSV
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" />
              Print
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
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
              onClick={() => setTab(id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === id
                  ? "bg-[#07865e] text-white"
                  : "border border-[#e2eae5] bg-white text-[#4a5c53] hover:bg-[#f5f8f6]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          {(tab === "pnl" || tab === "cash-flow") && (
            <>
              <span className="font-medium text-[#6b7d73]">From</span>
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-[150px]"
              />
            </>
          )}
          <span className="font-medium text-[#6b7d73]">
            {tab === "pnl" || tab === "cash-flow" ? "To" : "As of"}
          </span>
          <Input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-[150px]"
          />
        </div>
      </div>

      {tab === "trial-balance" && (
        <Card className="space-y-4">
          {tbQuery.isLoading ? (
            <p className="text-sm text-[#6b7d73]">Loading trial balance...</p>
          ) : tbQuery.data ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f5f8f6] px-4 py-3 text-xs">
                <div className="flex gap-6">
                  <div>
                    <span className="text-[#6b7d73]">Total Debits: </span>
                    <span className="font-mono font-bold text-[#16261e]">
                      {formatLKR(tbQuery.data.total_debits)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6b7d73]">Total Credits: </span>
                    <span className="font-mono font-bold text-[#16261e]">
                      {formatLKR(tbQuery.data.total_credits)}
                    </span>
                  </div>
                </div>
                <StatusBadge status={tbQuery.data.balanced ? "active" : "inactive"} />
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                    <tr>
                      <th className="px-4 py-2.5">Code</th>
                      <th className="px-4 py-2.5">Account</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5 text-right">Debits</th>
                      <th className="px-4 py-2.5 text-right">Credits</th>
                      <th className="px-4 py-2.5 text-right">Net Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef3f0]">
                    {tbQuery.data.lines.map((l) => (
                      <tr key={l.account_id}>
                        <td className="px-4 py-2.5 font-mono text-xs font-semibold">{l.code}</td>
                        <td className="px-4 py-2.5">{l.name}</td>
                        <td className="px-4 py-2.5 capitalize text-[#4a5c53]">{l.type}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs">
                          {formatLKR(l.debit_total)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs">
                          {formatLKR(l.credit_total)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold">
                          {formatLKR(l.balance)}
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
            <p className="text-sm text-[#6b7d73]">Loading profit & loss...</p>
          ) : pnlQuery.data ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                  <p className="text-xs text-[#6b7d73]">Total Income</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                    {formatLKR(pnlQuery.data.total_income)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                  <p className="text-xs text-[#6b7d73]">Gross Profit</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                    {formatLKR(pnlQuery.data.gross_profit)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                  <p className="text-xs text-[#6b7d73]">Total Expenses</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                    {formatLKR(pnlQuery.data.total_expenses)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#e9f6ef] p-3.5">
                  <p className="text-xs font-semibold text-[#056b4b]">Net Profit</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#056b4b]">
                    {formatLKR(pnlQuery.data.net_profit)}
                  </p>
                </div>
              </div>
              <SectionTable title="Income" rows={pnlQuery.data.income} />
              <SectionTable title="Cost of Goods Sold" rows={pnlQuery.data.cogs} />
              <SectionTable title="Operating Expenses" rows={pnlQuery.data.expenses} />
            </>
          ) : null}
        </Card>
      )}

      {tab === "balance-sheet" && (
        <Card className="space-y-5">
          {bsQuery.isLoading ? (
            <p className="text-sm text-[#6b7d73]">Loading balance sheet...</p>
          ) : bsQuery.data ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                  <p className="text-xs text-[#6b7d73]">Total Assets</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                    {formatLKR(bsQuery.data.total_assets)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                  <p className="text-xs text-[#6b7d73]">Total Liabilities</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                    {formatLKR(bsQuery.data.total_liabilities)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                  <p className="text-xs text-[#6b7d73]">Retained Earnings</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                    {formatLKR(bsQuery.data.retained_earnings)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#e9f6ef] p-3.5">
                  <p className="text-xs font-semibold text-[#056b4b]">Total Equity</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#056b4b]">
                    {formatLKR(bsQuery.data.total_equity)}
                  </p>
                </div>
              </div>
              <SectionTable title="Assets" rows={bsQuery.data.assets} />
              <SectionTable title="Liabilities" rows={bsQuery.data.liabilities} />
              <SectionTable title="Equity" rows={bsQuery.data.equity} />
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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                  <p className="text-xs text-[#6b7d73]">Total Inflows</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                    {formatLKR(cfQuery.data.total_inflows)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#f5f8f6] p-3.5">
                  <p className="text-xs text-[#6b7d73]">Total Outflows</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#16261e]">
                    {formatLKR(cfQuery.data.total_outflows)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#e9f6ef] p-3.5">
                  <p className="text-xs font-semibold text-[#056b4b]">Net Cash Flow</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#056b4b]">
                    {formatLKR(cfQuery.data.net_cash_flow)}
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                    <tr>
                      <th className="px-4 py-2.5">Book</th>
                      <th className="px-4 py-2.5 text-right">Inflows (LKR)</th>
                      <th className="px-4 py-2.5 text-right">Outflows (LKR)</th>
                      <th className="px-4 py-2.5 text-right">Net Flow (LKR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef3f0]">
                    {cfQuery.data.books.map((b) => (
                      <tr key={b.book_type}>
                        <td className="px-4 py-2.5 font-medium">{b.book_name}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs">
                          {formatLKR(b.inflows)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs">
                          {formatLKR(b.outflows)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold">
                          {formatLKR(b.net_flow)}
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
    </div>
  );
}
