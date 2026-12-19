"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";
import { financialValue } from "@/features/workspace/branch-books";

export interface CashFlowPoint {
  label: string;
  from: string;
  to: string;
  income: number;
  expenses: number;
  incomeAmount: string;
  expensesAmount: string;
  netAmount: string;
}

const PERIOD_OPTIONS = [
  { value: "Last 7 days", shortLabel: "7D Daily" },
  { value: "Last 14 days", shortLabel: "14D Daily" },
  { value: "This month", shortLabel: "Month" },
  { value: "Last 6 months", shortLabel: "6M" },
  { value: "This year", shortLabel: "Year" },
] as const;

function formatAxisTick(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(Math.round(value));
}

function parseAmount(value?: string): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function CashFlowChartCard({
  period,
  onPeriodChange,
  income,
  expenses,
  net,
  chartData,
  chartMax,
  available,
  pending,
  error,
}: {
  period: string;
  onPeriodChange: (nextPeriod: string) => void;
  income: string;
  expenses: string;
  net: string;
  chartData: CashFlowPoint[];
  chartMax: number;
  available: boolean;
  pending: boolean;
  error: boolean;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const displayAmount = (val: string) =>
    !available ? "Unavailable" : pending ? "Loading…" : error ? "Unavailable" : financialValue(val);

  const incomeNum = parseAmount(income);
  const netNum = parseAmount(net);
  const marginPct =
    available && !pending && !error && incomeNum > 0
      ? Math.round((netNum / incomeNum) * 100)
      : null;

  const isDaily = period === "Last 7 days" || period === "Last 14 days";
  const isDense = chartData.length > 8;
  const activePoint = hoveredIndex !== null ? chartData[hoveredIndex] ?? null : null;

  const yTicks = [chartMax, chartMax * 0.75, chartMax * 0.5, chartMax * 0.25, 0];

  return (
    <article className="card cashflow-card flex flex-col justify-between gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="section-kicker">CASH FLOW</span>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-[#16261e]">
            Income &amp; expenses
          </h2>
          <p className="text-xs text-[#6b7d73]">
            {isDaily ? `Daily comparison · ${period.toLowerCase()}` : `Posted ledger totals · ${period.toLowerCase()}`}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Select cash flow timeframe"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#e3ebe6] bg-[#f4f8f5] p-1"
        >
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setHoveredIndex(null);
                  onPeriodChange(opt.value);
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? "bg-white text-[#056b4b] shadow-xs ring-1 ring-[#d7e5dc]"
                    : "text-[#617268] hover:text-[#16261e]"
                }`}
              >
                {opt.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="rounded-xl border border-[#e6eee9] bg-[#fbfdfb] px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#6b7d73]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#07865e]" />
              Income
            </span>
            <ArrowDownLeft className="h-3.5 w-3.5 text-[#07865e]" />
          </div>
          <p className="mt-1 truncate font-mono text-base font-bold tabular-nums text-[#16261e]">
            {displayAmount(income)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#7a8b82]">{period}</p>
        </div>

        <div className="rounded-xl border border-[#e6eee9] bg-[#fbfdfb] px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#6b7d73]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#d97706]" />
              Expenses
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[#d97706]" />
          </div>
          <p className="mt-1 truncate font-mono text-base font-bold tabular-nums text-[#16261e]">
            {displayAmount(expenses)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#7a8b82]">Operating &amp; COGS</p>
        </div>

        <div
          className={`rounded-xl border px-3.5 py-2.5 ${
            netNum < 0
              ? "border-[#fecaca] bg-[#fef2f2]/60"
              : "border-[#cce7d8] bg-[#edf8f2]/70"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[#4d6256]">
            <span>Net cash flow</span>
            {netNum < 0 ? (
              <TrendingDown className="h-3.5 w-3.5 text-[#b91c1c]" />
            ) : (
              <TrendingUp className="h-3.5 w-3.5 text-[#056b4b]" />
            )}
          </div>
          <p
            className={`mt-1 truncate font-mono text-base font-bold tabular-nums ${
              netNum < 0 ? "text-[#b91c1c]" : "text-[#056b4b]"
            }`}
          >
            {displayAmount(net)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5c7265]">
            {marginPct !== null ? `${marginPct}% net margin` : "Income minus expenses"}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-[#e6eee9] bg-[#fbfdfb] p-4">
        <div className="mb-3 flex min-h-[26px] flex-wrap items-center justify-between gap-2 text-xs">
          {activePoint ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#16261e]">
              <span className="rounded-md bg-[#e9f6ef] px-2 py-0.5 text-[11px] font-semibold text-[#056b4b]">
                {activePoint.from === activePoint.to
                  ? activePoint.label
                  : `${activePoint.label} (${activePoint.from} – ${activePoint.to})`}
              </span>
              <span>
                In: <strong className="font-mono tabular-nums text-[#056b4b]">{financialValue(activePoint.incomeAmount)}</strong>
              </span>
              <span>
                Out: <strong className="font-mono tabular-nums text-[#b45309]">{financialValue(activePoint.expensesAmount)}</strong>
              </span>
              <span>
                Net:{" "}
                <strong
                  className={`font-mono tabular-nums ${
                    parseAmount(activePoint.netAmount) < 0 ? "text-[#b91c1c]" : "text-[#16261e]"
                  }`}
                >
                  {financialValue(activePoint.netAmount)}
                </strong>
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-[#7a8b82]">
              Hover any {isDaily ? "day" : "period"} to inspect exact income, expenses &amp; net
            </span>
          )}

          <div className="flex items-center gap-3 text-[11px] font-medium text-[#55665d]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#07865e]" />
              Income
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#e59322]" />
              Expenses
            </span>
          </div>
        </div>

        <div
          className="flex gap-3"
          role="img"
          aria-label={`Income and expenses for ${period.toLowerCase()}`}
        >
          <div className="flex h-48 w-10 shrink-0 flex-col justify-between pb-6 text-right font-mono text-[10px] text-[#86948c]">
            {yTicks.map((tick, idx) => (
              <span key={idx} className="leading-none">
                {formatAxisTick(tick)}
              </span>
            ))}
          </div>

          <div className="relative flex min-w-0 flex-1 flex-col">
            <div className="relative h-42 w-full">
              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                {[0, 1, 2, 3].map((line) => (
                  <div key={line} className="w-full border-t border-dashed border-[#e5ede8]" />
                ))}
                <div className="w-full border-t border-[#d3dfd8]" />
              </div>

              <div
                className="relative z-10 grid h-full items-end gap-1 px-1"
                style={{ gridTemplateColumns: `repeat(${Math.max(1, chartData.length)}, minmax(0, 1fr))` }}
              >
                {chartData.map((point, index) => {
                  const isActive = hoveredIndex === index;
                  const incVal = parseAmount(point.incomeAmount);
                  const expVal = parseAmount(point.expensesAmount);
                  const incHeight = incVal > 0 ? Math.max(4, Math.round(point.income)) : 0;
                  const expHeight = expVal > 0 ? Math.max(4, Math.round(point.expenses)) : 0;
                  const barWidthClass = isDense ? "w-2 sm:w-2.5" : "w-3 sm:w-4";

                  return (
                    <div
                      key={`${point.from}-${point.label}`}
                      onMouseEnter={() => setHoveredIndex(index)}
                      onMouseLeave={() => setHoveredIndex(null)}
                      onClick={() => setHoveredIndex(isActive ? null : index)}
                      className={`group flex h-full cursor-pointer items-end justify-center gap-1 rounded-t-lg px-0.5 transition-colors ${
                        isActive ? "bg-[#07865e]/[0.07]" : "hover:bg-[#07865e]/[0.04]"
                      }`}
                    >
                      <div
                        title={`${point.label} Income: ${financialValue(point.incomeAmount)}`}
                        style={{ height: incHeight > 0 ? `${incHeight}%` : "2px" }}
                        className={`${barWidthClass} rounded-t-md transition-all duration-300 ${
                          pending
                            ? "animate-pulse bg-[#dce6e0]"
                            : incHeight > 0
                              ? "bg-gradient-to-t from-[#07865e] to-[#14a374] shadow-xs"
                              : "bg-[#d6e4dc]"
                        }`}
                      />
                      <div
                        title={`${point.label} Expenses: ${financialValue(point.expensesAmount)}`}
                        style={{ height: expHeight > 0 ? `${expHeight}%` : "2px" }}
                        className={`${barWidthClass} rounded-t-md transition-all duration-300 ${
                          pending
                            ? "animate-pulse bg-[#dce6e0]"
                            : expHeight > 0
                              ? "bg-gradient-to-t from-[#d97706] to-[#f59e0b] shadow-xs"
                              : "bg-[#eadccb]"
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              className="mt-1.5 grid gap-1 px-1 text-center"
              style={{ gridTemplateColumns: `repeat(${Math.max(1, chartData.length)}, minmax(0, 1fr))` }}
            >
              {chartData.map((point, index) => {
                const isActive = hoveredIndex === index;
                const hideLabelOnDense = isDense && index % 2 === 1 && index !== chartData.length - 1;
                return (
                  <span
                    key={`${point.from}-label`}
                    className={`truncate text-[10px] font-medium transition-colors ${
                      isActive ? "font-semibold text-[#056b4b]" : "text-[#6b7d73]"
                    } ${hideLabelOnDense ? "hidden sm:block" : ""}`}
                  >
                    {point.label}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
