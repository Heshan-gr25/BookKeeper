"use client";

import { Plus, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  createWorkspaceBill,
  listWorkspaceBills,
  listWorkspaceSuppliers,
  recordWorkspaceBillPayment,
  type WorkspaceBillItem,
} from "@/lib/api/workspace";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function BillsPage() {
  const { accessToken, user } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const perms = user?.permissions ?? [];
  const canWrite = perms.includes("journal:write");
  const canPay = canWrite || perms.includes("cashbook:write");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [billNumber, setBillNumber] = useState("");
  const [billDate, setBillDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [description, setDescription] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const query = useQuery({
    queryKey: ["workspace", "bills", { limit: PAGE_SIZE, offset, search, status: statusFilter }],
    queryFn: () =>
      listWorkspaceBills(accessToken!, {
        limit: PAGE_SIZE,
        offset,
        search: search || undefined,
        status: statusFilter || undefined,
      }),
    enabled: Boolean(accessToken),
  });

  const suppliersQuery = useQuery({
    queryKey: ["workspace", "suppliers", { limit: 200, offset: 0 }],
    queryFn: () => listWorkspaceSuppliers(accessToken!, { limit: 200, offset: 0 }),
    enabled: Boolean(accessToken),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createWorkspaceBill(accessToken!, {
        supplier_id: supplierId,
        bill_number: billNumber.trim(),
        bill_date: billDate,
        due_date: dueDate,
        description: description.trim() || undefined,
        total_amount: Number(totalAmount).toFixed(2),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "bills"] });
      queryClient.invalidateQueries({ queryKey: ["workspace", "suppliers"] });
      setBillNumber("");
      setDescription("");
      setTotalAmount("");
      setDrawerOpen(false);
      setFeedback({ kind: "ok", text: "Supplier bill recorded." });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not record bill.",
      }),
  });

  const payMutation = useMutation({
    mutationFn: (input: { billId: string; amount: string }) =>
      recordWorkspaceBillPayment(accessToken!, input.billId, input.amount),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "bills"] });
      queryClient.invalidateQueries({ queryKey: ["workspace", "suppliers"] });
      setFeedback({ kind: "ok", text: "Bill payment recorded." });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not record payment.",
      }),
  });

  const columns = useMemo<DataTableColumn<WorkspaceBillItem>[]>(
    () => [
      {
        accessorKey: "bill_number",
        header: "Bill #",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#16261e]">
            {row.original.bill_number}
          </span>
        ),
      },
      { accessorKey: "supplier_name", header: "Supplier" },
      { accessorKey: "bill_date", header: "Date" },
      { accessorKey: "due_date", header: "Due" },
      {
        accessorKey: "total_amount",
        header: "Total",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{formatLKR(row.original.total_amount)}</span>
        ),
      },
      {
        accessorKey: "outstanding",
        header: "Outstanding",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{formatLKR(row.original.outstanding)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      ...(canPay
        ? [
            {
              id: "actions",
              header: "Actions",
              cell: ({ row }: { row: { original: WorkspaceBillItem } }) =>
                row.original.status === "open" || row.original.status === "partial" ? (
                  <button
                    type="button"
                    disabled={payMutation.isPending}
                    onClick={() => {
                      const amt = window.prompt(
                        `Payment amount in LKR (outstanding: ${row.original.outstanding}):`,
                        row.original.outstanding
                      );
                      if (amt && Number(amt) > 0) {
                        payMutation.mutate({
                          billId: row.original.id,
                          amount: Number(amt).toFixed(2),
                        });
                      }
                    }}
                    className="rounded-lg bg-[#16261e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#243b30]"
                  >
                    Pay bill
                  </button>
                ) : null,
            },
          ]
        : []),
    ],
    [canPay, payMutation.isPending]
  );

  const pagination = query.data?.pagination;
  const activeSuppliers = (suppliersQuery.data?.suppliers ?? []).filter((s) => s.is_active);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bills & expenses"
        subtitle="Track supplier bills, due dates, and accounts payable settlements."
        actions={
          canWrite ? (
            <Button onClick={() => setDrawerOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              New bill
            </Button>
          ) : undefined
        }
      />

      {feedback && (
        <Card
          className={
            feedback.kind === "ok"
              ? "border-[#ccebd9] bg-[#e9f6ef] py-2.5 text-xs font-medium text-[#056b4b]"
              : "border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]"
          }
        >
          {feedback.text}
        </Card>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="Search by bill number or supplier..."
              className="pl-9"
            />
          </div>
          <div className="w-[180px]">
            <CustomSelect
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setOffset(0);
              }}
              options={[
                { value: "", label: "All statuses" },
                { value: "open", label: "Open" },
                { value: "partial", label: "Partial" },
                { value: "paid", label: "Paid" },
                { value: "cancelled", label: "Cancelled" },
              ]}
            />
          </div>
        </div>
        <DataTable
          columns={columns}
          data={query.data?.bills ?? []}
          loading={query.isLoading}
          emptyTitle="No bills found"
          serverPagination={
            pagination
              ? {
                  total: pagination.total,
                  limit: pagination.limit,
                  offset: pagination.offset,
                  onPageChange: setOffset,
                }
              : undefined
          }
        />
      </Card>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30">
          <div className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#16261e]">New supplier bill</h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-[#6b7d73] hover:bg-[#f5f8f6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="space-y-4"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Supplier</label>
                <CustomSelect
                  value={supplierId}
                  onChange={setSupplierId}
                  options={[
                    { value: "", label: "Select supplier..." },
                    ...activeSuppliers.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` })),
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Bill #</label>
                <Input required value={billNumber} onChange={(e) => setBillNumber(e.target.value)} placeholder="BILL-2026-001" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Bill date</label>
                  <Input type="date" required value={billDate} onChange={(e) => setBillDate(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Due date</label>
                  <Input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Description</label>
                <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Monthly stock delivery" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Total amount (LKR)</label>
                <Input type="number" step="0.01" min="0.01" required value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? "Saving..." : "Record bill"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
