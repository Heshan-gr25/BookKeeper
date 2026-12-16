"use client";

import { useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Input } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { BranchDialog } from "./branch-dialog";
import type { PageMeta } from "@/lib/api/types";
import type { useLedgerFilters } from "./ledger-records";

type Filters = ReturnType<typeof useLedgerFilters>;

function Fields<T extends { id: string }>({
  item,
  columns,
  detail = false,
}: {
  item: T;
  columns: DataTableColumn<T>[];
  detail?: boolean;
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm [overflow-wrap:anywhere]">
      {columns.map((col, index) => {
        const key = col.accessorKey;
        const actions = col.id === "actions";
        if (detail && actions) return null;
        const status = key === "status" || key === "is_active";
        const date = key?.endsWith("_date");
        const value = col.cell
          ? col.cell({ row: { original: item } })
          : key
            ? String(item[key] ?? "")
            : "";
        return (
          <div
            key={key ?? col.id}
            className={
              status
                ? "row-start-1 col-start-2 justify-self-end"
                : index === 0 || date
                  ? "min-w-0"
                  : actions
                    ? "col-span-2 [&_button]:min-h-11"
                    : "col-span-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
            }
          >
            <dt className={actions ? "sr-only" : "text-xs font-medium mb-1"}>
              {col.header}
            </dt>
            <dd
              className={
                col.align === "right" ? "tabular-nums font-semibold" : ""
              }
            >
              {value === "" ? "Unavailable" : value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function Register<T extends { id: string }>({
  label,
  searchLabel,
  filters,
  options,
  rows,
  columns,
  page,
  pending,
  error,
  retry,
  detailTitle,
}: {
  label: string;
  searchLabel: string;
  filters: Filters;
  options?: { value: string; label: string }[];
  rows: T[];
  columns: DataTableColumn<T>[];
  page?: PageMeta;
  pending: boolean;
  error: Error | null;
  retry: () => void;
  detailTitle?: string;
}) {
  const [selected, setSelected] = useState("");
  const current = rows.find((item) => item.id === selected);
  const waiting = pending || filters.text !== filters.search;
  const filtered = !!(filters.text || filters.status);
  const busyError = error as (Error & { status?: number }) | null;
  const offset = page?.offset ?? filters.offset;
  const limit = page?.limit ?? 25;
  const total = page?.total;
  const open = (item: T) => (
    <Button
      className="min-h-11"
      variant="secondary"
      size="sm"
      onClick={() => setSelected(item.id)}
    >
      Details
    </Button>
  );
  const desktop: DataTableColumn<T>[] = detailTitle
    ? [
        ...columns,
        {
          id: "detail",
          header: "Details",
          cell: ({ row }) => open(row.original),
        },
      ]
    : columns;
  return (
    <div className="@container/register flex flex-col min-w-0 gap-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-end gap-3 text-xs font-semibold">
        <label className="min-w-0 flex-[2_1_16rem] space-y-1.5">
          <span className="block">{searchLabel}</span>
          <Input
            type="search"
            className="min-h-11"
            value={filters.text}
            onChange={(e) => filters.setText(e.target.value)}
          />
        </label>
        {options && (
          <div className="min-w-0 flex-[1_1_12rem] space-y-1.5">
            <span className="block">Status</span>
            <CustomSelect
              variant="form"
              ariaLabel="Status"
              className="[&_.bk-select-trigger]:min-h-11! [&_.bk-select-menu]:w-full! [&_.bk-select-menu]:min-w-full!"
              value={filters.status}
              onChange={filters.changeStatus}
              options={options}
            />
          </div>
        )}
        {filtered && (
          <Button variant="secondary" onClick={filters.clear}>
            Clear filters
          </Button>
        )}
      </div>
      <div
        className={
          waiting || error || !rows.length
            ? "hidden"
            : "hidden @5xl/register:block order-2"
        }
      >
        <div className="hidden @5xl/register:block [&_td]:max-w-60 [&_td.text-right]:max-w-none [&_td.text-right]:whitespace-nowrap">
          <DataTable
            columns={desktop}
            data={rows}
            pageSize={Math.max(rows.length, 1)}
          />
        </div>
      </div>
      {waiting ? (
        <p role="status" className="py-6 text-sm">
          Loading {label}…
        </p>
      ) : busyError ? (
        <div role="alert" className="space-y-3 text-sm">
          <p>
            {busyError.status === 403
              ? "Access restricted."
              : busyError.status === 402
                ? "Subscription restriction."
                : `Could not load ${label}.`}{" "}
            {busyError.message}
          </p>
          <Button variant="secondary" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : (
        <>
          <div
            role="status"
            className="flex flex-wrap justify-between gap-2 text-xs"
          >
            {rows.length ? (
              <span>
                {page
                  ? `${offset + 1}–${offset + rows.length} of ${total}`
                  : `${rows.length} loaded`}{" "}
                {label}
              </span>
            ) : (
              <p className="py-5 text-sm">
                {offset
                  ? "This page has no records."
                  : filtered
                    ? `No matching ${label}. Try clearing the filters.`
                    : `No ${label} yet.`}
              </p>
            )}
            {rows.length > 1 && (
              <span className="hidden @5xl/register:block">
                Column sorting applies to this page.
              </span>
            )}
          </div>
          {!!rows.length && (
            <ul
              aria-label={label}
              className="divide-y divide-(--line) @5xl/register:hidden"
            >
              {rows.map((item) => (
                <li key={item.id} className="space-y-2 py-4">
                  <Fields item={item} columns={columns} />
                  {detailTitle && open(item)}
                </li>
              ))}
            </ul>
          )}
          {(offset > 0 || (total !== undefined && total > limit)) && (
            <nav
              aria-label={`${label} pages`}
              className="order-3 flex flex-wrap justify-end gap-2 border-t border-(--line) pt-3"
            >
              <Button
                variant="secondary"
                disabled={offset <= 0}
                onClick={() => filters.setOffset(Math.max(0, offset - limit))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={total === undefined || offset + limit >= total}
                onClick={() => filters.setOffset(offset + limit)}
              >
                Next
              </Button>
            </nav>
          )}
          {detailTitle && (
            <BranchDialog
              title={detailTitle}
              open={!!current}
              onClose={() => setSelected("")}
            >
              {current && <Fields item={current} columns={columns} detail />}
            </BranchDialog>
          )}
        </>
      )}
    </div>
  );
}
