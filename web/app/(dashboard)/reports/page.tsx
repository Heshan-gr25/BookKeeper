"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  FileBarChart2,
  Landmark,
  Printer,
  Scale,
  Search,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  getARAgingReport,
  getBalanceSheetReport,
  getCashFlowReport,
  getProfitAndLossReport,
  getTrialBalanceReport,
  type ReportAccountLine,
} from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { financialValue } from "@/features/workspace/branch-books";
import { csvLabel } from "@/features/workspace/report-display";

type ReportTab = "trial-balance" | "pnl" | "balance-sheet" | "cash-flow" | "ar-aging";

function formatDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function SectionTable({
  title,
  rows,
}: {
  title: string;
  rows: ReportAccountLine[];
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
        {title}
      </h3>
      <div className="min-w-0 overflow-x-auto rounded-xl border border-[#e8eeea]">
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
                <td colSpan={3} className="px-4 py-5 text-center text-xs text-[#6b7d73]">
                  No posted activity in this section
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.account_id} className="hover:bg-[#fafcfb]">
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#16261e]">
                    {r.code}
                  </td>
                  <td className="px-4 py-2.5 text-xs font-medium text-[#16261e]">{r.name}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-[#16261e]">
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
  const { accessToken, user, tenant } = useWorkspaceSession();
  const canViewReports = user?.permissions?.includes("reports:view") ?? true;

  const [tab, setTab] = useState<ReportTab>("trial-balance");
  const [searchQuery, setSearchQuery] = useState("");
  const [activePreset, setActivePreset] = useState<string>("today");
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-01-01`;
  });
  const [toDate, setToDate] = useState(() => formatDateIso(new Date()));

  const applyRangePreset = (preset: "this-month" | "last-month" | "this-quarter" | "ytd") => {
    const now = new Date();
    setActivePreset(preset);
    if (preset === "this-month") {
      setFromDate(formatDateIso(new Date(now.getFullYear(), now.getMonth(), 1)));
      setToDate(formatDateIso(now));
    } else if (preset === "last-month") {
      setFromDate(formatDateIso(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setToDate(formatDateIso(new Date(now.getFullYear(), now.getMonth(), 0)));
    } else if (preset === "this-quarter") {
      const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
      setFromDate(formatDateIso(new Date(now.getFullYear(), qStartMonth, 1)));
      setToDate(formatDateIso(now));
    } else {
      setFromDate(`${now.getFullYear()}-01-01`);
      setToDate(formatDateIso(now));
    }
  };

  const applyAsOfPreset = (preset: "today" | "end-last-month" | "end-last-quarter") => {
    const now = new Date();
    setActivePreset(preset);
    if (preset === "today") {
      setToDate(formatDateIso(now));
    } else if (preset === "end-last-month") {
      setToDate(formatDateIso(new Date(now.getFullYear(), now.getMonth(), 0)));
    } else {
      const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
      setToDate(formatDateIso(new Date(now.getFullYear(), qStartMonth, 0)));
    }
  };

  const tbQuery = useQuery({
    queryKey: ["workspace", "reports", "trial-balance", tenant?.id, toDate],
    queryFn: () => getTrialBalanceReport(accessToken!, toDate),
    enabled: Boolean(accessToken && canViewReports) && tab === "trial-balance",
  });

  const pnlQuery = useQuery({
    queryKey: ["workspace", "reports", "pnl", tenant?.id, fromDate, toDate],
    queryFn: () => getProfitAndLossReport(accessToken!, fromDate, toDate),
    enabled: Boolean(accessToken && canViewReports) && tab === "pnl",
  });

  const bsQuery = useQuery({
    queryKey: ["workspace", "reports", "balance-sheet", tenant?.id, toDate],
    queryFn: () => getBalanceSheetReport(accessToken!, toDate),
    enabled: Boolean(accessToken && canViewReports) && tab === "balance-sheet",
  });

  const cfQuery = useQuery({
    queryKey: ["workspace", "reports", "cash-flow", tenant?.id, fromDate, toDate],
    queryFn: () => getCashFlowReport(accessToken!, fromDate, toDate),
    enabled: Boolean(accessToken && canViewReports) && tab === "cash-flow",
  });

  const arQuery = useQuery({
    queryKey: ["workspace", "reports", "ar-aging", tenant?.id, toDate],
    queryFn: () => getARAgingReport(accessToken!, toDate),
    enabled: Boolean(accessToken && canViewReports) && tab === "ar-aging",
  });

  const current = {
    "trial-balance": tbQuery,
    pnl: pnlQuery,
    "balance-sheet": bsQuery,
    "cash-flow": cfQuery,
    "ar-aging": arQuery,
  }[tab];

  const reportTitle = {
    "trial-balance": "Trial balance",
    pnl: "Profit & loss",
    "balance-sheet": "Balance sheet",
    "cash-flow": "Cash flow",
    "ar-aging": "Accounts receivable aging",
  }[tab];

  const q = searchQuery.trim().toLowerCase();
  const filterAccountLines = (lines?: ReportAccountLine[]) => {
    const list = lines ?? [];
    if (!q) return list;
    return list.filter(
      (l) => l.code.toLowerCase().includes(q) || l.name.toLowerCase().includes(q),
    );
  };

  const filteredTbLines = useMemo(
    () => filterAccountLines(tbQuery.data?.lines),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tbQuery.data?.lines, q],
  );

  const filteredArRows = useMemo(() => {
    const list = arQuery.data?.customers ?? [];
    if (!q) return list;
    return list.filter(
      (c) =>
        c.customer_code.toLowerCase().includes(q) ||
        c.customer_name.toLowerCase().includes(q),
    );
  }, [arQuery.data?.customers, q]);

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
        all.map((l) => `${l.code},${csvLabel(l.name)},${l.type},${l.balance}`).join("\n");
    } else if (tab === "balance-sheet" && bsQuery.data) {
      const all = [
        ...(bsQuery.data.assets ?? []),
        ...(bsQuery.data.liabilities ?? []),
        ...(bsQuery.data.equity ?? []),
      ];
      csv =
        "Code,Account,Type,Balance\n" +
        all.map((l) => `${l.code},${csvLabel(l.name)},${l.type},${l.balance}`).join("\n");
    } else if (tab === "cash-flow" && cfQuery.data) {
      csv =
        "Book,Inflows,Outflows,NetFlow\n" +
        (cfQuery.data.books ?? [])
          .map((b) => `${csvLabel(b.book_name)},${b.inflows},${b.outflows},${b.net_flow}`)
          .join("\n");
    } else if (tab === "ar-aging" && arQuery.data) {
      csv =
        "CustomerCode,CustomerName,Current,Days1To30,Days31To60,Days61To90,Days90Plus,TotalOutstanding\n" +
        (arQuery.data.customers ?? [])
          .map(
            (c) =>
              `${c.customer_code},${csvLabel(c.customer_name)},${c.current},${c.days_1_30},${c.days_31_60},${c.days_61_90},${c.days_90_plus},${c.total_outstanding}`,
          )
          .join("\n");
    }
    if (!csv) return;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bookkeeper-${tab}-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!canViewReports) {
    return (
      <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5">
        <PageHeader
          title="Financial reports"
          subtitle="You do not have permission to view financial reports in this branch."
        />
        <Card role="alert" className="border-[#f3c6cc] bg-[#fdf2f4] text-xs font-medium text-[#a32035]">
          Missing required permission: <span className="font-mono">reports:view</span>.
        </Card>
      </div>
    );
  }

  const isRangeReport = tab === "pnl" || tab === "cash-flow";

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5">
      {/* Print-only Formal Letterhead */}
      <div className="hidden border-b border-[#16261e] pb-3 print:block">
        <p className="text-lg font-bold text-[#16261e]">{tenant?.name || "BookKeeper Branch"}</p>
        <p className="text-sm font-semibold text-[#4a5c53]">{reportTitle}</p>
        <p className="text-xs text-[#6b7d73]">
          {isRangeReport ? `Period: ${fromDate} to ${toDate}` : `As of: ${toDate}`}
        </p>
      </div>

      <div className="print:hidden">
        <PageHeader
          title="Financial reports"
          subtitle="Review posted branch statements, AR aging, and export reports to CSV or print."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={exportCSV}
                disabled={current.isLoading || !current.data}
              >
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
      </div>

      {/* Standalone Report Tab Switcher + Contextual Presets */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="inline-flex flex-wrap rounded-xl bg-[#e7efe9] p-1">
          {(
            [
              ["trial-balance", "Trial Balance"],
              ["pnl", "Profit & Loss"],
              ["balance-sheet", "Balance Sheet"],
              ["cash-flow", "Cash Flow"],
              ["ar-aging", "AR Aging"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                const nextIsRange = key === "pnl" || key === "cash-flow";
                setActivePreset(nextIsRange ? "ytd" : "today");
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                tab === key
                  ? "bg-white text-[#056b4b] shadow-sm"
                  : "text-[#5c6f64] hover:text-[#16261e]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isRangeReport
            ? (
                [
                  ["this-month", "This month"],
                  ["last-month", "Last month"],
                  ["this-quarter", "This quarter"],
                  ["ytd", "YTD"],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyRangePreset(preset)}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    activePreset === preset
                      ? "border-[#07865e]/40 bg-[#eaf6ef] text-[#056b4b]"
                      : "border-[#d6e2dc] bg-white text-[#4a5c53] hover:border-[#07865e] hover:text-[#056b4b]"
                  }`}
                >
                  {label}
                </button>
              ))
            : (
                [
                  ["today", "Today"],
                  ["end-last-month", "End of last month"],
                  ["end-last-quarter", "End of last quarter"],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyAsOfPreset(preset)}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    activePreset === preset
                      ? "border-[#07865e]/40 bg-[#eaf6ef] text-[#056b4b]"
                      : "border-[#d6e2dc] bg-white text-[#4a5c53] hover:border-[#07865e] hover:text-[#056b4b]"
                  }`}
                >
                  {label}
                </button>
              ))}
        </div>
      </div>

      {/* Dynamic 3-Card KPI Stat Row */}
      {tab === "trial-balance" && tbQuery.data && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Total debits</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#16261e]">
                {financialValue(tbQuery.data.total_debits)}
              </p>
              <p className="text-[11px] text-[#7c8982]">As of {toDate}</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
              <ArrowDownLeft className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Total credits</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#16261e]">
                {financialValue(tbQuery.data.total_credits)}
              </p>
              <p className="text-[11px] text-[#7c8982]">{(tbQuery.data.lines ?? []).length} active accounts</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#e9f0ec] text-[#16261e]">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Ledger check</p>
              <p className={`text-lg font-bold ${tbQuery.data.balanced ? "text-[#056b4b]" : "text-[#a32035]"}`}>
                {tbQuery.data.balanced ? "Balanced" : "Out of balance"}
              </p>
              <p className="text-[11px] text-[#7c8982]">Debits equal credits</p>
            </div>
            <div className={`grid h-9 w-9 place-items-center rounded-xl ${tbQuery.data.balanced ? "bg-[#eaf6ef] text-[#07865e]" : "bg-[#fdf2f4] text-[#a32035]"}`}>
              <Scale className="h-4 w-4" />
            </div>
          </Card>
        </section>
      )}

      {tab === "pnl" && pnlQuery.data && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Total income</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#056b4b]">
                {financialValue(pnlQuery.data.total_income)}
              </p>
              <p className="text-[11px] text-[#7c8982]">{fromDate} – {toDate}</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
              <TrendingUp className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Total expenses</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#16261e]">
                {financialValue(pnlQuery.data.total_expenses)}
              </p>
              <p className="text-[11px] text-[#7c8982]">COGS: {financialValue(pnlQuery.data.total_cogs)}</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#fdf2f4] text-[#a32035]">
              <TrendingDown className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Net profit</p>
              <p className={`font-mono text-xl font-bold tracking-tight tabular-nums ${Number(pnlQuery.data.net_profit) >= 0 ? "text-[#056b4b]" : "text-[#a32035]"}`}>
                {financialValue(pnlQuery.data.net_profit)}
              </p>
              <p className="text-[11px] text-[#7c8982]">Gross profit: {financialValue(pnlQuery.data.gross_profit)}</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#e9f0ec] text-[#16261e]">
              <FileBarChart2 className="h-4 w-4" />
            </div>
          </Card>
        </section>
      )}

      {tab === "balance-sheet" && bsQuery.data && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Total assets</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#16261e]">
                {financialValue(bsQuery.data.total_assets)}
              </p>
              <p className="text-[11px] text-[#7c8982]">As of {toDate}</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
              <Landmark className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Liabilities &amp; equity</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#16261e]">
                {financialValue(
                  (
                    Number(bsQuery.data.total_liabilities || 0) +
                    Number(bsQuery.data.total_equity || 0)
                  ).toFixed(2),
                )}
              </p>
              <p className="text-[11px] text-[#7c8982]">
                Liab: {financialValue(bsQuery.data.total_liabilities)} · Eq: {financialValue(bsQuery.data.total_equity)}
              </p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#e9f0ec] text-[#16261e]">
              <Scale className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Equation check</p>
              <p className={`text-lg font-bold ${bsQuery.data.balanced ? "text-[#056b4b]" : "text-[#a32035]"}`}>
                {bsQuery.data.balanced ? "Balanced" : "Variance detected"}
              </p>
              <p className="text-[11px] text-[#7c8982]">Assets = Liabilities + Equity</p>
            </div>
            <div className={`grid h-9 w-9 place-items-center rounded-xl ${bsQuery.data.balanced ? "bg-[#eaf6ef] text-[#07865e]" : "bg-[#fdf2f4] text-[#a32035]"}`}>
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </Card>
        </section>
      )}

      {tab === "cash-flow" && cfQuery.data && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Total inflows</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#056b4b]">
                {financialValue(cfQuery.data.total_inflows)}
              </p>
              <p className="text-[11px] text-[#7c8982]">{fromDate} – {toDate}</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
              <ArrowDownLeft className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Total outflows</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#16261e]">
                {financialValue(cfQuery.data.total_outflows)}
              </p>
              <p className="text-[11px] text-[#7c8982]">{(cfQuery.data.books ?? []).length} books</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#fdf2f4] text-[#a32035]">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Net cash movement</p>
              <p className={`font-mono text-xl font-bold tracking-tight tabular-nums ${Number(cfQuery.data.net_cash_flow) >= 0 ? "text-[#056b4b]" : "text-[#a32035]"}`}>
                {financialValue(cfQuery.data.net_cash_flow)}
              </p>
              <p className="text-[11px] text-[#7c8982]">Inflows minus outflows</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#e9f0ec] text-[#16261e]">
              <Scale className="h-4 w-4" />
            </div>
          </Card>
        </section>
      )}

      {tab === "ar-aging" && arQuery.data && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Total receivables</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#16261e]">
                {financialValue(arQuery.data.total_outstanding)}
              </p>
              <p className="text-[11px] text-[#7c8982]">{arQuery.data.customers.length} customers with open balance</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#e9f0ec] text-[#16261e]">
              <Landmark className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Current (not due)</p>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums text-[#056b4b]">
                {financialValue(arQuery.data.total_current)}
              </p>
              <p className="text-[11px] text-[#7c8982]">Within payment terms</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
              <Clock className="h-4 w-4" />
            </div>
          </Card>
          <Card className="flex items-start justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">Overdue balance</p>
              <p className={`font-mono text-xl font-bold tracking-tight tabular-nums ${Number(arQuery.data.total_overdue) > 0 ? "text-[#d97706]" : "text-[#056b4b]"}`}>
                {financialValue(arQuery.data.total_overdue)}
              </p>
              <p className="text-[11px] text-[#7c8982]">Past due date as of {toDate}</p>
            </div>
            <div className={`grid h-9 w-9 place-items-center rounded-xl ${Number(arQuery.data.total_overdue) > 0 ? "bg-[#fef3c7] text-[#d97706]" : "bg-[#eaf6ef] text-[#07865e]"}`}>
              <AlertTriangle className="h-4 w-4" />
            </div>
          </Card>
        </section>
      )}

      {/* Report Body */}
      <Card className="space-y-4">
        {/* Statement Header & Compact Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eef3f0] pb-4 print:hidden">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm font-bold text-[#16261e]">{reportTitle}</h2>
            <span className="rounded-full bg-[#f1f6f3] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#4a5c53]">
              {isRangeReport ? `${fromDate} → ${toDate}` : `As of ${toDate}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7c8982]" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  tab === "ar-aging"
                    ? "Search customer..."
                    : "Search account..."
                }
                className="pl-9"
              />
            </div>
            {isRangeReport && (
              <Input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setActivePreset("");
                }}
                className="w-36"
              />
            )}
            <Input
              type="date"
              aria-label={isRangeReport ? "To date" : "As of date"}
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setActivePreset("");
              }}
              className="w-36"
            />
          </div>
        </div>
        {current.isLoading ? (
          <div className="space-y-2.5 py-4">
            <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
            <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
            <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
          </div>
        ) : current.isError ? (
          <div role="alert" className="rounded-xl border border-[#f3c6cc] bg-[#fdf2f4] p-4 text-xs font-medium text-[#a32035]">
            Could not load {reportTitle.toLowerCase()}. Please retry or check your branch permissions.
          </div>
        ) : tab === "trial-balance" && tbQuery.data ? (
          filteredTbLines.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#dce5e0] bg-[#fbfdfb] px-6 py-12 text-center">
              <div className="mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-[#eaf6ef] text-[#07865e]">
                <FileBarChart2 className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-[#16261e]">No posted ledger lines yet</p>
              <p className="mt-1 max-w-sm text-xs text-[#6b7d73]">
                Record and post transactions or journal entries to populate your branch Trial Balance.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2 print:hidden">
                <Link href="/transactions/new">
                  <Button variant="primary">Record transaction</Button>
                </Link>
                <Link href="/journals/new">
                  <Button variant="secondary">New journal entry</Button>
                </Link>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Account</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Debits (LKR)</th>
                    <th className="px-4 py-3 text-right">Credits (LKR)</th>
                    <th className="px-4 py-3 text-right">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f0]">
                  {filteredTbLines.map((line) => (
                    <tr key={line.account_id} className="hover:bg-[#fafcfb]">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#16261e]">{line.code}</td>
                      <td className="px-4 py-3 text-xs font-medium text-[#16261e]">{line.name}</td>
                      <td className="px-4 py-3 text-xs capitalize text-[#6b7d73]">{line.type}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#16261e]">
                        {financialValue(line.debit_total)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#16261e]">
                        {financialValue(line.credit_total)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#16261e]">
                        {financialValue(line.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === "pnl" && pnlQuery.data ? (
          <div className="space-y-6">
            <SectionTable title="Income" rows={filterAccountLines(pnlQuery.data.income)} />
            <SectionTable title="Cost of goods sold (COGS)" rows={filterAccountLines(pnlQuery.data.cogs)} />
            <SectionTable title="Operating expenses" rows={filterAccountLines(pnlQuery.data.expenses)} />
          </div>
        ) : tab === "balance-sheet" && bsQuery.data ? (
          <div className="space-y-6">
            <SectionTable title="Assets" rows={filterAccountLines(bsQuery.data.assets)} />
            <SectionTable title="Liabilities" rows={filterAccountLines(bsQuery.data.liabilities)} />
            <SectionTable title="Equity" rows={filterAccountLines(bsQuery.data.equity)} />
          </div>
        ) : tab === "cash-flow" && cfQuery.data ? (
          <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                <tr>
                  <th className="px-4 py-3">Accounting book</th>
                  <th className="px-4 py-3 text-right">Inflows (LKR)</th>
                  <th className="px-4 py-3 text-right">Outflows (LKR)</th>
                  <th className="px-4 py-3 text-right">Net flow (LKR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef3f0]">
                {(cfQuery.data.books ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-xs text-[#6b7d73]">
                      No posted cash flow activity for this period.
                    </td>
                  </tr>
                ) : (
                  (cfQuery.data.books ?? []).map((b) => (
                    <tr key={b.book_type} className="hover:bg-[#fafcfb]">
                      <td className="px-4 py-3 text-xs font-semibold text-[#16261e]">{b.book_name}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#056b4b]">
                        {financialValue(b.inflows)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#16261e]">
                        {financialValue(b.outflows)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#16261e]">
                        {financialValue(b.net_flow)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : tab === "ar-aging" && arQuery.data ? (
          filteredArRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#dce5e0] bg-[#fbfdfb] px-6 py-12 text-center">
              <div className="mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-[#eaf6ef] text-[#07865e]">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-[#16261e]">No open customer receivables</p>
              <p className="mt-1 max-w-sm text-xs text-[#6b7d73]">
                All sent invoices are settled or no invoices have been issued as of {toDate}.
              </p>
              <div className="mt-5 print:hidden">
                <Link href="/invoices/new">
                  <Button variant="primary">New invoice</Button>
                </Link>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3 text-right">Current</th>
                    <th className="px-4 py-3 text-right">1–30 days</th>
                    <th className="px-4 py-3 text-right">31–60 days</th>
                    <th className="px-4 py-3 text-right">61–90 days</th>
                    <th className="px-4 py-3 text-right">90+ days</th>
                    <th className="px-4 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f0]">
                  {filteredArRows.map((c) => (
                    <tr key={c.customer_id} className="hover:bg-[#fafcfb]">
                      <td className="px-4 py-3">
                        <p className="text-xs font-semibold text-[#16261e]">{c.customer_name}</p>
                        <p className="font-mono text-[11px] text-[#6b7d73]">{c.customer_code}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#056b4b]">
                        {financialValue(c.current)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#16261e]">
                        {financialValue(c.days_1_30)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#16261e]">
                        {financialValue(c.days_31_60)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#d97706]">
                        {financialValue(c.days_61_90)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#a32035]">
                        {financialValue(c.days_90_plus)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-bold tabular-nums text-[#16261e]">
                        {financialValue(c.total_outstanding)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </Card>
    </div>
  );
}
