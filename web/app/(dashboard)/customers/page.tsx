"use client";

import { Plus, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCreateWorkspaceCustomerMutation,
  useUpdateWorkspaceCustomerMutation,
  useWorkspaceCustomers,
} from "@/hooks/use-workspace-queries";
import type { WorkspaceCustomerItem } from "@/lib/api/types";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function CustomersPage() {
  const { accessToken, user } = useWorkspaceSession();
  const perms = user?.permissions ?? [];
  const canWrite = perms.includes("sales:write") || perms.includes("journal:write");

  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [creditLimit, setCreditLimit] = useState("0.00");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const query = useWorkspaceCustomers(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
  });
  const createMutation = useCreateWorkspaceCustomerMutation(accessToken);
  const updateMutation = useUpdateWorkspaceCustomerMutation(accessToken);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await createMutation.mutateAsync({
        code: code.trim(),
        name: name.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        credit_limit: creditLimit.trim() || "0.00",
      });
      setCode("");
      setName("");
      setEmail("");
      setPhone("");
      setCreditLimit("0.00");
      setDrawerOpen(false);
      setFeedback({ kind: "ok", text: "Customer created." });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not create customer.",
      });
    }
  };

  const handleToggleActive = async (item: WorkspaceCustomerItem) => {
    setFeedback(null);
    try {
      await updateMutation.mutateAsync({
        customerId: item.id,
        is_active: !item.is_active,
      });
      setFeedback({
        kind: "ok",
        text: `${item.name} ${item.is_active ? "deactivated" : "activated"}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not update customer.",
      });
    }
  };

  const columns = useMemo<DataTableColumn<WorkspaceCustomerItem>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#16261e]">{row.original.code}</span>
        ),
      },
      { accessorKey: "name", header: "Customer name" },
      { accessorKey: "email", header: "Email" },
      { accessorKey: "phone", header: "Phone" },
      {
        accessorKey: "credit_limit",
        header: "Credit limit",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{formatLKR(row.original.credit_limit)}</span>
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
        accessorKey: "is_active",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.is_active ? "active" : "inactive"} />,
      },
      ...(canWrite
        ? [
            {
              id: "actions",
              header: "Actions",
              cell: ({ row }: { row: { original: WorkspaceCustomerItem } }) => (
                <button
                  type="button"
                  disabled={updateMutation.isPending}
                  onClick={() => handleToggleActive(row.original)}
                  className="rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-medium text-[#16261e] hover:bg-[#f5f8f6] disabled:opacity-50"
                >
                  {row.original.is_active ? "Deactivate" : "Activate"}
                </button>
              ),
            },
          ]
        : []),
    ],
    [canWrite, updateMutation.isPending]
  );

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        subtitle="Manage branch customers, credit limits, and open receivable exposure."
        actions={
          canWrite ? (
            <Button variant="primary" onClick={() => setDrawerOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              New customer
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
              placeholder="Search by customer code, name, or email..."
              className="pl-9"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.customers ?? []}
          loading={query.isLoading}
          emptyTitle="No customers found"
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

      <ResponsiveModal
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="New customer"
        subtitle="Add a customer profile for invoicing and statements."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Customer code</label>
              <Input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. CUST-001"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Credit limit (LKR)</label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Customer name</label>
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Serendib Traders (Pvt) Ltd"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Email</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="accounts@customer.lk"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Phone</label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+94 11 234 5678"
              />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 pt-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDrawerOpen(false)}
              className="h-11 sm:h-auto"
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending} className="h-11 sm:h-auto">
              {createMutation.isPending ? "Saving..." : "Create customer"}
            </Button>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
}
