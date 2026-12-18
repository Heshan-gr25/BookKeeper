"use client";

import { apiFetch } from "@/lib/api/http";
import { skipToken, useQueries, useQuery } from "@tanstack/react-query";
import { getProfitAndLossReport, getTrialBalanceReport } from "@/lib/api/workspace";
import { accountingCashBalance } from "@/features/workspace/daily-cash-summary";
import { dashboardLedgerPeriods } from "@/features/workspace/dashboard-ledger";

export function useDashboardLedger(token: string | null, tenant: string | undefined, date: string, period: string, enabled: boolean) {
  const periods = dashboardLedgerPeriods(period, date);
  const available = enabled && Boolean(token && tenant);
  const overview=useQuery({queryKey:["workspace","financial-overview",tenant],queryFn: token && tenant ? ()=>apiFetch<{invoice_count:number;pending_cheques:string;outstanding:string;total_billed:string;total_paid:string}>("/api/v1/financial-overview",{accessToken:token,authScope:"workspace"}):skipToken,refetchOnWindowFocus:true});
  const accounts = useQuery({ queryKey: ["workspace", "reports", "trial-balance", tenant, date], queryFn: available && token ? () => getTrialBalanceReport(token, date) : skipToken, refetchOnWindowFocus: true });
  const series = useQueries({ queries: periods.map((range) => ({ queryKey: ["workspace", "reports", "pnl", tenant, range.from, range.to], queryFn: available && token ? () => getProfitAndLossReport(token, range.from, range.to) : skipToken, staleTime: 30_000 })) });
  const add = (left: string, right: string) => accountingCashBalance(left, right, "0") ?? "0.00";
  const rows = series.map((query, index) => ({ label: periods[index].label, income: query.data?.total_income ?? "0.00", expenses: add(query.data?.total_expenses ?? "0.00", query.data?.total_cogs ?? "0.00") }));
  const income = rows.reduce((sum, row) => add(sum, row.income), "0.00");
  const expenses = rows.reduce((sum, row) => add(sum, row.expenses), "0.00");
  // Number is used only for chart geometry. Money labels retain exact decimal strings.
  const chartMax = Math.max(1, ...rows.flatMap((row) => [Number(row.income), Number(row.expenses)]));
  const chartData = rows.map((row) => ({ label: row.label, income: Math.max(0, Number(row.income) / chartMax * 100), expenses: Math.max(0, Number(row.expenses) / chartMax * 100) }));
  return { accounts, overview, income, expenses, chartMax, chartData, pending: series.some((query) => query.isPending), error: series.some((query) => query.isError), available };
}
