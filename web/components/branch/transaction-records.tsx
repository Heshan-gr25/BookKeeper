import Link from "next/link";
import { TransactionVoucherActions } from "./transaction-voucher-actions";
import { useMemo, useState } from "react";
import { CustomSelect } from "@/components/ui/custom-select";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/primitives";
import { bookLabel, compareAmounts, financialValue } from "@/features/workspace/branch-books";
import type { WorkspaceTransactionItem as Entry } from "@/lib/api/types";
import type { ReactNode } from "react";

const reference = (entry: Entry) => entry.reference || entry.id.slice(0, 8);
const amount = (entry: Entry) => entry.book_debits !== undefined ? <div className="space-y-1 text-xs tabular-nums">{entry.book_debits && !/^0(?:\.0+)?$/.test(entry.book_debits) && <p className="text-[#056b4b]">Dr {financialValue(entry.book_debits)}</p>}{entry.book_credits && !/^0(?:\.0+)?$/.test(entry.book_credits) && <p>Cr {financialValue(entry.book_credits)}</p>}</div> : <strong className="tabular-nums">{financialValue(entry.amount)}</strong>;

function formatRecordedTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Colombo" });
}

const columns: DataTableColumn<Entry & { amountRank: number }>[] = [
  {
    accessorKey: "reference",
    header: "Reference",
    cell: ({ row }) => <strong>{reference(row.original)}</strong>,
  },
  {
    accessorKey: "transaction_date",
    header: "Date & Time",
    cell: ({ row }) => {
      const recordedTime = formatRecordedTime(row.original.created_at);
      return (
        <div className="leading-tight">
          <div className="font-medium text-[#16261e]">{row.original.transaction_date}</div>
          {recordedTime && (
            <div className="font-mono text-[11px] text-[#7c8982]">{recordedTime}</div>
          )}
        </div>
      );
    },
  },
  { accessorKey: "description", header: "Description" },
  { accessorKey: "book_type", header: "Recorded in", cell: ({ row }) => bookLabel(row.original.book_type) },
  {
    accessorKey: "amountRank",
    header: "Amount",
    align: "right",
    cell: ({ row }) => amount(row.original),
  },
  { accessorKey: "state", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.state} /> },
];

export function TransactionRecords({
  entries,
  action,
  canViewJournal = false,
}: {
  entries: Entry[];
  canViewJournal?: boolean;
  action?: (entry: Entry) => ReactNode;
}) {
  const rowAction = (entry: Entry) => <div className="space-y-2">{entry.journal_entry_id && <TransactionVoucherActions id={entry.journal_entry_id} reference={entry.reference} date={entry.transaction_date} book={entry.book_type} />}{action?.(entry)}</div>;
  const linkedColumns = columns.map((column) => column.accessorKey === "reference" && canViewJournal ? { ...column, cell: ({ row }: { row: { original: Entry } }) => <Link href={`/journals?search=${encodeURIComponent(row.original.journal_entry_id ?? row.original.id)}`} className="font-semibold text-[#056b4b] hover:underline">{reference(row.original)}</Link> } : column);
  const [order, setOrder] = useState("Default order");
  const ranked = useMemo(() => {
    const sorted = [...new Set(entries.map((entry) => entry.amount))].sort(compareAmounts);
    const ranks = new Map(sorted.map((value, index) => [value, index]));
    return entries.map((entry) => ({ ...entry, amountRank: ranks.get(entry.amount) ?? sorted.length }));
  }, [entries]);
  const mobile =
    order === "Default order"
      ? ranked
      : [...ranked].sort((a, b) =>
          order === "Lowest first" ? a.amountRank - b.amountRank : b.amountRank - a.amountRank,
        );
  return (
    <div className="@container/records min-w-0 [overflow-wrap:anywhere]">
      <div className="hidden @4xl/records:block [&_td]:max-w-64 [&_td:nth-child(2)]:whitespace-nowrap [&_td:nth-child(5)]:whitespace-nowrap [&_td:nth-child(5)]:max-w-none">
        <p className="mb-2 text-xs">Column sorting applies to this page.</p>
        <DataTable
          columns={[
            ...linkedColumns,
            {id:"actions",header:"Actions",cell:({row})=>rowAction(row.original)},
          ]}
          data={ranked}
          pageSize={entries.length}
        />
      </div>
      {entries.length > 1 && (
        <div className="space-y-1 text-sm @4xl/records:hidden">
          Sort amount on this page
          <CustomSelect
            ariaLabel="Sort amount on this page"
            variant="form"
            value={order}
            options={["Default order", "Lowest first", "Highest first"]}
            onChange={setOrder}
          />
        </div>
      )}
      <ul className="divide-y divide-(--line) @4xl/records:hidden">
        {mobile.map((entry) => (
          <li key={entry.id} className="space-y-2 py-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{canViewJournal ? <Link href={`/journals?search=${encodeURIComponent(entry.journal_entry_id ?? entry.id)}`} className="text-[#056b4b] hover:underline">{reference(entry)}</Link> : reference(entry)}</strong>
              <time dateTime={entry.transaction_date}>{entry.transaction_date}</time>
            </div>
            <p>{entry.description}</p>
            <div className="flex flex-wrap justify-between gap-2">
              <span>{bookLabel(entry.book_type)}</span>
              {amount(entry)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusBadge status={entry.state} />
              {rowAction(entry)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
