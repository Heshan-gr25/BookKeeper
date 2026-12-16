"use client";

import { ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Button, EmptyState } from "./primitives";

export interface DataTableColumn<TData> {
  id?: string;
  accessorKey?: keyof TData & string;
  header: string;
  align?: "left" | "right";
  enableSorting?: boolean;
  cell?: (ctx: { row: { original: TData } }) => ReactNode;
}

export interface DataTableProps<TData> {
  columns: DataTableColumn<TData>[];
  data: TData[];
  loading?: boolean;
  pageSize?: number;
  filterKey?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  loadingRows?: number;
  /** Optional server-side pagination controls. */
  serverPagination?: {
    total: number;
    limit: number;
    offset: number;
    onPageChange: (nextOffset: number) => void;
  };
}

export function DataTable<TData>({
  columns,
  data,
  loading = false,
  pageSize = 20,
  filterKey,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting your filters or adding a new entry.",
  emptyAction,
  loadingRows = 5,
  serverPagination,
}: DataTableProps<TData>) {
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDesc, setSortDesc] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  const [previousFilter, setPreviousFilter] = useState(filterKey);
  if (filterKey !== previousFilter) {
    setPreviousFilter(filterKey);
    setPageIndex(0);
  }

  const sortedData = useMemo(() => {
    if (!sortCol) return data;
    const copy = [...data];
    copy.sort((a, b) => {
      const av = (a as Record<string, unknown>)[sortCol];
      const bv = (b as Record<string, unknown>)[sortCol];
      const aStr = av === null || av === undefined ? "" : String(av);
      const bStr = bv === null || bv === undefined ? "" : String(bv);
      const cmp = aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: "base" });
      return sortDesc ? -cmp : cmp;
    });
    return copy;
  }, [data, sortCol, sortDesc]);

  const pageCount = serverPagination ? 1 : Math.max(1, Math.ceil(sortedData.length / pageSize));
  const safePageIndex = Math.min(pageIndex, pageCount - 1);
  const visibleRows = serverPagination
    ? sortedData
    : sortedData.slice(safePageIndex * pageSize, (safePageIndex + 1) * pageSize);

  function toggleSort(key: string) {
    setPageIndex(0);
    if (sortCol === key) {
      if (sortDesc) {
        setSortCol(null);
        setSortDesc(false);
      } else {
        setSortDesc(true);
      }
    } else {
      setSortCol(key);
      setSortDesc(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-2 py-6">
        <span className="sr-only" role="status">Loading records</span>
        {Array.from({ length: loadingRows }).map((_, i) => (
          <div key={i} className="h-11 w-full animate-pulse rounded-md bg-[#eff4f1]" />
        ))}
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return (
    <div className="w-full">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13.5px]">
          <thead>
            <tr className="border-b border-[#e8efeb] text-[11px] font-semibold tracking-[0.05em] text-[#6b7d73] uppercase">
              {columns.map((col, idx) => {
                const colKey = col.id ?? col.accessorKey ?? String(idx);
                const canSort = Boolean(col.accessorKey) && col.enableSorting !== false;
                const isRight = col.align === "right";
                return (
                  <th
                    key={colKey}
                    scope="col"
                    aria-sort={canSort && sortCol === col.accessorKey ? (sortDesc ? "descending" : "ascending") : undefined}
                    className={`px-3 py-2.5 whitespace-nowrap ${isRight ? "text-right" : "text-left"}`}
                  >
                    {canSort && col.accessorKey ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.accessorKey!)}
                        className={`inline-flex cursor-pointer items-center gap-1 uppercase tracking-[0.05em] hover:text-[#16261e] ${
                          isRight ? "justify-end" : ""
                        }`}
                      >
                        {col.header}
                        <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eff4f1]">
            {visibleRows.map((item, rowIdx) => (
              <tr key={rowIdx} className="transition-colors hover:bg-[#f8fbf9]">
                {columns.map((col, colIdx) => {
                  const colKey = col.id ?? col.accessorKey ?? String(colIdx);
                  const isRight = col.align === "right";
                  const content = col.cell
                    ? col.cell({ row: { original: item } })
                    : col.accessorKey
                      ? String((item as Record<string, unknown>)[col.accessorKey] ?? "—")
                      : "—";
                  return (
                    <td
                      key={colKey}
                      className={`px-3 py-3 align-middle text-[#1b2b25] ${isRight ? "text-right" : "text-left"}`}
                    >
                      {content}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {serverPagination ? (
        <div className="mt-4 flex items-center justify-between border-t border-[#eff4f1] pt-3 text-xs text-[#6b7d73]">
          <span>
            Showing {serverPagination.offset + 1}–
            {Math.min(serverPagination.offset + data.length, serverPagination.total)} of{" "}
            {serverPagination.total}
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={serverPagination.offset <= 0}
              onClick={() =>
                serverPagination.onPageChange(
                  Math.max(0, serverPagination.offset - serverPagination.limit)
                )
              }
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={serverPagination.offset + serverPagination.limit >= serverPagination.total}
              onClick={() =>
                serverPagination.onPageChange(serverPagination.offset + serverPagination.limit)
              }
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ) : pageCount > 1 ? (
        <div className="mt-4 flex items-center justify-between border-t border-[#eff4f1] pt-3 text-xs text-[#6b7d73]">
          <span>
            Page {safePageIndex + 1} of {pageCount} ({data.length} rows)
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={safePageIndex <= 0}
              onClick={() => setPageIndex(Math.max(0, safePageIndex - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={safePageIndex + 1 >= pageCount}
              onClick={() => setPageIndex((p) => Math.min(pageCount - 1, p + 1))}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
