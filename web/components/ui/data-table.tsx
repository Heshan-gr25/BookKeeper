"use client";

import { ChevronsUpDown, ChevronDown, ChevronUp } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "./primitives";

export interface DataTableColumn<T> {
  id?: string;
  accessorKey?: Extract<keyof T, string> | string;
  header: string;
  cell?: (context: { row: { original: T; index: number } }) => ReactNode;
  enableSorting?: boolean;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  loading?: boolean;
  pageSize?: number;
  emptyTitle?: string;
  emptyDescription?: string;
}

type SortState = { key: string; direction: "asc" | "desc" } | null;

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function DataTable<T>({
  columns,
  data,
  loading = false,
  pageSize = 10,
  emptyTitle = "Nothing to show yet",
  emptyDescription,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState>(null);
  const [page, setPage] = useState(0);

  const sortedRows = useMemo(() => {
    if (!sort) return data;
    const column = columns.find(
      (candidate) => (candidate.id ?? candidate.accessorKey) === sort.key
    );
    const accessor = column?.accessorKey;
    if (!accessor) return data;
    const factor = sort.direction === "asc" ? 1 : -1;
    return [...data].sort(
      (a, b) =>
        compareValues(
          (a as Record<string, unknown>)[accessor],
          (b as Record<string, unknown>)[accessor]
        ) * factor
    );
  }, [columns, data, sort]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const start = currentPage * pageSize;
  const visibleRows = sortedRows.slice(start, start + pageSize);

  function toggleSort(key: string) {
    setSort((previous) => {
      if (!previous || previous.key !== key) return { key, direction: "asc" };
      if (previous.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  }

  if (loading) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading table">
        {Array.from({ length: 5 }).map((_, index) => (
          <div
            key={index}
            className="h-11 animate-pulse rounded-lg bg-[#f2f6f4]"
            style={{ animationDelay: `${index * 60}ms` }}
          />
        ))}
      </div>
    );
  }

  if (sortedRows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[#e8eeea]">
              {columns.map((column) => {
                const key = column.id ?? column.accessorKey ?? column.header;
                const canSort = column.enableSorting !== false && Boolean(column.accessorKey);
                const active = sort?.key === key;
                return (
                  <th
                    key={key}
                    scope="col"
                    className="px-3 py-2.5 text-[11px] font-semibold tracking-[0.04em] text-[#6b7d73] uppercase"
                  >
                    {canSort ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(key)}
                        className="inline-flex items-center gap-1.5 rounded-md text-[11px] font-semibold tracking-[0.04em] text-[#6b7d73] uppercase transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:text-[#16261e]"
                        aria-label={`Sort by ${column.header}`}
                      >
                        {column.header}
                        {active ? (
                          sort?.direction === "asc" ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )
                        ) : (
                          <ChevronsUpDown className="h-3.5 w-3.5 opacity-45" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row, index) => (
              <tr
                key={index}
                className="border-b border-[#f1f5f3] text-[13px] text-[#2b3d33] transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] last:border-b-0 hover:bg-[#fafcfb]"
              >
                {columns.map((column) => {
                  const key = column.id ?? column.accessorKey ?? column.header;
                  return (
                    <td key={key} className="px-3 py-3 align-middle">
                      {column.cell
                        ? column.cell({ row: { original: row, index: start + index } })
                        : column.accessorKey
                          ? String((row as Record<string, unknown>)[column.accessorKey] ?? "")
                          : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#eff4f1] pt-3">
          <p className="text-xs text-[#6b7d73]">
            Showing <span className="font-semibold text-[#16261e]">{start + 1}</span>–
            <span className="font-semibold text-[#16261e]">
              {Math.min(start + pageSize, sortedRows.length)}
            </span>{" "}
            of <span className="font-semibold text-[#16261e]">{sortedRows.length}</span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage(Math.max(0, currentPage - 1))}
              disabled={currentPage === 0}
              className="inline-flex h-8 items-center rounded-[9px] border border-[#dce5e0] bg-white px-3 text-xs font-medium text-[#1b2b25] transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#f5f8f6] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Previous
            </button>
            <span className="text-xs text-[#6b7d73]">
              Page {currentPage + 1} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage(Math.min(totalPages - 1, currentPage + 1))}
              disabled={currentPage >= totalPages - 1}
              className="inline-flex h-8 items-center rounded-[9px] border border-[#dce5e0] bg-white px-3 text-xs font-medium text-[#1b2b25] transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#f5f8f6] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
