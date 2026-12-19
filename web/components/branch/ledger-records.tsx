"use client";

import { useEffect, useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, EmptyState, Input, LoadError } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { rankLedgerRows } from "@/features/workspace/ledger-view";
import type { PageMeta } from "@/lib/api/types";

export function useLedgerFilters(initial: string | (() => string) = "") {
  const [text, setText] = useState(initial);
  const [search, setSearch] = useState(text);
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (text === search) return;
    const timer = window.setTimeout(() => {
      setSearch(text);
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [text, search]);

  function changeStatus(value: string) {
    setOffset(0);
    setStatus(value);
    setSearch(text);
  }
  function clear() {
    setText("");
    setSearch("");
    setStatus("");
    setOffset(0);
  }
  return {
    text,
    setText,
    search,
    status,
    changeStatus,
    offset,
    setOffset,
    clear,
  };
}

export function LedgerFilters({
  filters,
  label,
  statusLabel,
  options,
  children,
  extraActive,
  onClear,
}: {
  filters: ReturnType<typeof useLedgerFilters>;
  label: string;
  statusLabel: string;
  options: { value: string; label: string }[];
  children?: React.ReactNode;
  extraActive?: boolean;
  onClear?: () => void;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end gap-3 text-xs font-semibold [&_.bk-select-trigger]:min-h-11! [&_.bk-select-menu]:min-w-full! [&_.bk-select-menu]:w-full!">
      <label className="min-w-0 flex-[2_1_16rem] space-y-1.5">
        <span className="block">{label}</span>
        <Input
          type="search"
          className="min-h-11"
          value={filters.text}
          onChange={(e) => filters.setText(e.target.value)}
        />
      </label>
      <div className="min-w-0 flex-[1_1_12rem] space-y-1.5">
        <span className="block">{statusLabel}</span>
        <CustomSelect
          variant="form"
          ariaLabel={statusLabel}
          value={filters.status}
          options={options}
          onChange={filters.changeStatus}
        />
      </div>
      {children}
      {(filters.text || filters.status || extraActive) && (
        <Button
          variant="secondary"
          onClick={() => {
            filters.clear();
            onClear?.();
          }}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
}

export function LedgerRecords<T extends { id: string }>({
  columns,
  rows,
  label,
  loading,
  error,
  retry,
  filtered,
  page,
  onPage,
  pageFilter,
  loadedRows,
  amount,
  emptyAction,
}: {
  columns: DataTableColumn<T>[];
  rows: T[];
  label: string;
  loading: boolean;
  error?: Error | null;
  retry?: () => void;
  filtered: boolean;
  page?: PageMeta;
  onPage: (offset: number) => void;
  pageFilter?: boolean;
  loadedRows?: T[];
  amount: (row: T) => string;
  emptyAction?: React.ReactNode;
}) {
  if (error) {
    return retry ? (
      <LoadError resource={label} retry={retry} variant="workspace" />
    ) : (
      <div role="alert" className="py-4 text-sm">
        Could not load {label}. {error.message}
      </div>
    );
  }
  if (loading)
    return (
      <div role="status" className="space-y-2 py-4">
        <span className="sr-only">Loading {label}</span>
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="h-11 animate-pulse rounded-md bg-[#eff4f1]" />
        ))}
      </div>
    );
  const desktop = rankLedgerRows(loadedRows ?? rows, amount);
  const { offset = 0, limit = 25, total = rows.length } = page ?? {};
  return (
    <div className="@container/ledger min-w-0 [overflow-wrap:anywhere]">
      <div
        role="status"
        className="mb-3 flex flex-wrap justify-between gap-2 text-xs"
      >
        <span>
          {pageFilter ? `${rows.length} matching on this page · ` : ""}
          {total} {label}
          {pageFilter ? " before type filter" : ""}
        </span>
        {!loadedRows && rows.length > 1 && (
          <span className="hidden @4xl/ledger:block">
            Column sorting applies to this page.
          </span>
        )}
      </div>
      {!rows.length ? (
        <EmptyState
          variant="workspace"
          title={
            offset >= total && offset > 0
              ? "No records left on this page"
              : filtered
                ? `No matching ${label}`
                : `No ${label} yet`
          }
          description={
            offset >= total && offset > 0
              ? "Return to the previous page to continue."
              : filtered
                ? "Try changing or clearing the active filters."
                : "There are no records to show in the current branch scope."
          }
          action={emptyAction}
        />
      ) : (
        <>
          <div className="hidden @4xl/ledger:block [&_td]:max-w-64">
            <DataTable<(typeof desktop)[number]>
              columns={columns.map((column) =>
                column.align === "right"
                  ? { ...column, accessorKey: "amountRank" }
                  : column,
              )}
              data={desktop}
              pageSize={loadedRows ? limit : desktop.length}
              filterKey={loadedRows?.map((r) => r.id).join(",")}
            />
          </div>
          <ul
            aria-label={label}
            className="divide-y divide-(--line) @4xl/ledger:hidden"
          >
            {rows.map((original) => (
              <li key={original.id} className="py-4">
                <dl className="grid grid-cols-2 items-start gap-x-3 gap-y-3 text-sm">
                  {columns.map((column, index) => {
                    const key = column.accessorKey;
                    const actions = column.id === "actions";
                    const value = column.cell
                      ? column.cell({ row: { original } })
                      : key
                        ? String(original[key] ?? "")
                        : "";
                    return (
                      <div
                        key={key ?? column.id}
                        className={
                          actions
                            ? "col-span-2 [&_button]:min-h-11 empty:hidden"
                            : index === 0
                              ? "min-w-0"
                              : key === "state" || key === "is_active"
                                ? "row-start-1 col-start-2 justify-self-end"
                                : index === 1 || column.align === "right"
                                  ? "col-span-2"
                                  : "min-w-0"
                        }
                      >
                        <dt
                          className={
                            actions ? "sr-only" : "mb-1 text-xs font-medium"
                          }
                        >
                          {column.header}
                        </dt>
                        <dd
                          className={
                            column.align === "right"
                              ? "font-semibold tabular-nums"
                              : ""
                          }
                        >
                          {value}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
      {(offset > 0 || total > limit) && (
        <nav
          aria-label={`${label} pages`}
          className={`mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-(--line) pt-3 text-xs ${loadedRows ? "@4xl/ledger:hidden" : ""}`}
        >
          <span>
            {offset >= total
              ? "Page unavailable"
              : `Page ${Math.floor(offset / limit) + 1} of ${Math.ceil(total / limit)}`}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={offset === 0}
              onClick={() => onPage(Math.max(0, offset - limit))}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              disabled={offset + limit >= total}
              onClick={() => onPage(offset + limit)}
            >
              Next
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
