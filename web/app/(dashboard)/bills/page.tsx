"use client";
import { colomboBusinessDate } from "@/lib/cash-opening";

import { BranchDialog } from "@/components/branch/branch-dialog";
import { PaymentDialog } from "@/components/branch/payment-dialog";
import { Plus } from "lucide-react";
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
import { Register } from "@/components/branch/register";
import { useLedgerFilters } from "@/components/branch/ledger-records";
import type { DataTableColumn } from "@/components/ui/data-table";
import {
  Button,
  Card,
  Input,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import {
  financialValue,
  normalizePaymentAmount,
} from "@/features/workspace/branch-books";

const PAGE_SIZE = 25;

export default function BillsPage() {
  const { accessToken, user } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const perms = user?.permissions ?? [];
  const canWrite = perms.includes("journal:write");
  const canPay = canWrite || perms.includes("cashbook:write");

  const filters = useLedgerFilters();
  const { offset, search, status: statusFilter } = filters;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [billNumber, setBillNumber] = useState("");
  const [billDate, setBillDate] = useState(() =>
    colomboBusinessDate(),
  );
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date(`${colomboBusinessDate()}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [description, setDescription] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [paymentRequestId,setPaymentRequestId]=useState("");
  const [paymentBill, setPaymentBill] = useState<WorkspaceBillItem | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const query = useQuery({
    queryKey: [
      "workspace",
      "bills",
      { limit: PAGE_SIZE, offset, search, status: statusFilter },
    ],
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
    queryFn: () =>
      listWorkspaceSuppliers(accessToken!, { limit: 200, offset: 0 }),
    enabled: Boolean(accessToken),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const normalizedAmount = normalizePaymentAmount(totalAmount);
      if (!supplierId) throw new Error("Select a supplier.");
      if (!normalizedAmount) {
        throw new Error("Enter a valid bill amount with no more than two decimal places.");
      }
      return createWorkspaceBill(accessToken!, {
        supplier_id: supplierId,
        bill_number: billNumber.trim(),
        bill_date: billDate,
        due_date: dueDate,
        description: description.trim() || undefined,
        total_amount: normalizedAmount,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace"] });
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
      recordWorkspaceBillPayment(accessToken!, input.billId, input.amount,paymentRequestId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace"] });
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
      {
        accessorKey: "due_date",
        header: "Due date",
        cell: ({ row }) => row.original.due_date || "Unavailable",
      },
      {
        accessorKey: "total_amount",
        align: "right",
        header: "Total",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {financialValue(row.original.total_amount)}
          </span>
        ),
      },
      {
        accessorKey: "paid_amount",
        header: "Paid",
        align: "right",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {financialValue(row.original.paid_amount)}
          </span>
        ),
      },
      {
        accessorKey: "outstanding",
        align: "right",
        header: "Outstanding",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {financialValue(row.original.outstanding)}
          </span>
        ),
      },
      {
        accessorKey: "description",
        header: "Description",
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <>
            <StatusBadge status={row.original.journal_state && row.original.journal_state !== "posted" ? row.original.journal_state : row.original.status} />
            {row.original.status === "partial" && (
              <span className="block text-xs">Partially paid</span>
            )}
          </>
        ),
      },
      ...(canPay
        ? [
            {
              id: "actions",
              header: "Actions",
              cell: ({ row }: { row: { original: WorkspaceBillItem } }) =>
                row.original.status === "open" ||
                row.original.status === "partial" ? (
                  <button
                    type="button"
                    disabled={payMutation.isPending || row.original.journal_state !== "posted"}
                    onClick={() => {setPaymentRequestId(crypto.randomUUID());setPaymentBill(row.original)}}
                    className="rounded-lg bg-[#16261e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#243b30]"
                  >
                    Pay bill
                  </button>
                ) : null,
            },
          ]
        : []),
    ],
    [canPay, payMutation.isPending],
  );

  const pagination = query.data?.pagination;
  const activeSuppliers = (suppliersQuery.data?.suppliers ?? []).filter(
    (s) => s.is_active,
  );

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5 [overflow-wrap:anywhere]">
      <PageHeader
        title="Bills & expenses"
        subtitle="Track supplier bills, due dates, and accounts payable settlements."
        actions={
          canWrite ? (
            <Button
              onClick={() => {
                setFeedback(null);
                setDrawerOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              New bill
            </Button>
          ) : undefined
        }
      />

      {feedback && !drawerOpen && (
        <Card
          role={feedback.kind === "ok" ? "status" : "alert"}
          className={
            feedback.kind === "ok"
              ? "border-[#ccebd9] bg-[#e9f6ef] py-2.5 text-xs font-medium text-[#056b4b]"
              : "border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]"
          }
        >
          {feedback.text}
        </Card>
      )}

      <Card className="min-w-0">
        <Register
          label="bills"
          searchLabel="Search by bill number, supplier or description"
          filters={filters}
          options={[
            { value: "", label: "All statuses" },
            { value: "open", label: "Open" },
            { value: "partial", label: "Partially paid" },
            { value: "paid", label: "Paid" },
            { value: "cancelled", label: "Cancelled" },
          ]}
          columns={columns}
          rows={query.data?.bills ?? []}
          page={pagination}
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      </Card>
      {paymentBill && (
        <PaymentDialog
          open
          title={`Record bill payment · ${paymentBill.bill_number}`}
          reference={paymentBill.bill_number}
          outstanding={paymentBill.available_to_pay ?? paymentBill.outstanding}
          pending={payMutation.isPending}
          onClose={() => setPaymentBill(null)}
          onSubmit={async (amount) => {
            try {
              await payMutation.mutateAsync({
                billId: paymentBill.id,
                amount,
              });
              setPaymentBill(null);
            } catch (err) {
              throw err instanceof Error
                ? err
                : new Error("Could not record bill payment.");
            }
          }}
        />
      )}

      <BranchDialog
        title="New supplier bill"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          {feedback?.kind === "err" && (
            <p role="alert" className="text-sm">
              {feedback.text}
            </p>
          )}
          <p className="text-xs">Fields marked * are required.</p>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
              Supplier
            </label>
            {suppliersQuery.isError ? (
              <div role="alert">
                Could not load suppliers.{" "}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void suppliersQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            ) : (
              <p role="status" className="text-xs">
                {suppliersQuery.isPending
                  ? "Loading suppliers…"
                  : !activeSuppliers.length
                    ? "No active suppliers in the loaded results."
                    : suppliersQuery.data?.pagination?.has_more
                      ? "Showing active suppliers from the first 200 records."
                      : null}
              </p>
            )}
            <CustomSelect
              ariaLabel="Supplier"
              variant="form"
              value={supplierId}
              onChange={setSupplierId}
              options={[
                { value: "", label: "Select supplier..." },
                ...activeSuppliers.map((s) => ({
                  value: s.id,
                  label: `${s.code} · ${s.name}`,
                })),
              ]}
            />
          </div>
          <div>
            <label
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
              htmlFor="billNumber"
            >
              Bill # *
            </label>
            <Input
              id="billNumber"
              required
              value={billNumber}
              onChange={(e) => setBillNumber(e.target.value)}
              placeholder="BILL-2026-001"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="billDate"
              >
                Bill date *
              </label>
              <Input
                id="billDate"
                type="date"
                required
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="dueDate"
              >
                Due date *
              </label>
              <Input
                id="dueDate"
                type="date"
                required
                min={billDate}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
              htmlFor="description"
            >
              Description
            </label>
            <Input
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Monthly stock delivery"
            />
          </div>
          <div>
            <label
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
              htmlFor="totalAmount"
            >
              Total amount (LKR) *
            </label>
            <Input
              id="totalAmount"
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              required
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
            />
          </div>
          <div className="flex flex-col-reverse gap-2 pt-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Record bill"}
            </Button>
          </div>
        </form>
      </BranchDialog>
    </div>
  );
}
