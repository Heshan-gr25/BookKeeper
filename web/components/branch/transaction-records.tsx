import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/primitives";
import { bookLabel, financialValue } from "@/features/workspace/branch-books";
import type { WorkspaceTransactionItem as Entry } from "@/lib/api/types";
import type { ReactNode } from "react";

const reference = (entry: Entry) => entry.reference || entry.id.slice(0, 8);
const amount = (entry: Entry) => <strong className="tabular-nums">{financialValue(entry.amount)}</strong>;

const columns: DataTableColumn<Entry>[] = [
  {
    accessorKey: "reference",
    header: "Reference",
    cell: ({ row }) => <strong>{reference(row.original)}</strong>,
  },
  { accessorKey: "transaction_date", header: "Date" },
  { accessorKey: "description", header: "Description" },
  { accessorKey: "book_type", header: "Book", cell: ({ row }) => bookLabel(row.original.book_type) },
  {
    accessorKey: "amount",
    header: "Amount",
    align: "right",
    enableSorting: false,
    cell: ({ row }) => amount(row.original),
  },
  { accessorKey: "state", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.state} /> },
];

export function TransactionRecords({
  entries,
  action,
}: {
  entries: Entry[];
  action?: (entry: Entry) => ReactNode;
}) {
  return (
    <div className="@container/records min-w-0 [overflow-wrap:anywhere]">
      <div className="hidden @4xl/records:block [&_td]:max-w-64 [&_td:nth-child(2)]:whitespace-nowrap [&_td:nth-child(5)]:whitespace-nowrap [&_td:nth-child(5)]:max-w-none">
        <p className="mb-2 text-xs">Column sorting applies to this page.</p>
        <DataTable
          columns={
            action
              ? [
                  ...columns,
                  {
                    id: "actions",
                    header: "Actions",
                    cell: ({ row }) => action(row.original),
                  },
                ]
              : columns
          }
          data={entries}
          pageSize={entries.length}
        />
      </div>
      <ul className="divide-y divide-(--line) @4xl/records:hidden">
        {entries.map((entry) => (
          <li key={entry.id} className="space-y-2 py-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{reference(entry)}</strong>
              <time dateTime={entry.transaction_date}>{entry.transaction_date}</time>
            </div>
            <p>{entry.description}</p>
            <div className="flex flex-wrap justify-between gap-2">
              <span>{bookLabel(entry.book_type)}</span>
              {amount(entry)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusBadge status={entry.state} />
              {action?.(entry)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
