"use client";

import { useMemo } from "react";
import { CalendarCheck2 } from "lucide-react";
import type { DailyCashCloseItem } from "@/lib/api/workspace";
import { Card, Button } from "@/components/ui/primitives";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { financialValue } from "@/features/workspace/branch-books";
import { cashDayState } from "@/features/workspace/daily-cash-summary";

export function DailyCloseHistory({ rows, onSelectDate }: { rows: DailyCashCloseItem[]; onSelectDate: (date: string) => void }) {
  const columns = useMemo<DataTableColumn<DailyCashCloseItem>[]>(() => [
    { accessorKey: "close_date", header: "Business date", cell: ({ row }) => <Button size="sm" variant="ghost" className="px-0 text-[#056b4b]" onClick={() => onSelectDate(row.original.close_date)}>{row.original.close_date}</Button> },
    { accessorKey: "expected_cash", header: "Expected", align: "right", cell: ({ row }) => <span className="tabular-nums">{financialValue(row.original.expected_cash)}</span> },
    { accessorKey: "counted_cash", header: "Counted", align: "right", cell: ({ row }) => <span className="tabular-nums">{financialValue(row.original.counted_cash)}</span> },
    { accessorKey: "variance", header: "Difference", align: "right", cell: ({ row }) => <span className="font-medium tabular-nums">{financialValue(row.original.variance)}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <span className={`inline-flex rounded-full px-2.5 py-1 text-xs ${row.original.status === "closed" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{cashDayState(row.original).label}</span> },
    { accessorKey: "notes", header: "Notes", cell: ({ row }) => <span className="block max-w-56 whitespace-normal text-xs text-[#61756a]">{row.original.notes || "—"}</span> },
  ], [onSelectDate]);
  return <Card className="space-y-4">
    <div className="flex items-center gap-3"><CalendarCheck2 size={18} className="text-[#61756a]" /><div><h2 className="text-base font-semibold">Recent closes</h2><p className="mt-1 text-xs text-[#61756a]">Select a date to view its saved count and review details.</p></div></div>
    <DataTable columns={columns} data={rows} pageSize={7} emptyTitle="No closing records yet" emptyDescription="Your first closing record will appear here after you count the drawer at day end." />
  </Card>;
}
