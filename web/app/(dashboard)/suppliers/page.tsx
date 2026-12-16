"use client";

import { Plus, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  createWorkspaceSupplier,
  listWorkspaceSuppliers,
  updateWorkspaceSupplier,
  type WorkspaceSupplierItem,
} from "@/lib/api/workspace";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { formatLKR } from "@/components/admin/admin-types";

const PAGE_SIZE = 25;

export default function SuppliersPage() {
  const { accessToken, user } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const canWrite = user?.permissions?.includes("journal:write") ?? false;

  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const query = useQuery({
    queryKey: ["workspace", "suppliers", { limit: PAGE_SIZE, offset, search }],
    queryFn: () =>
      listWorkspaceSuppliers(accessToken!, {
        limit: PAGE_SIZE,
        offset,
        search: search || undefined,
      }),
    enabled: Boolean(accessToken),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createWorkspaceSupplier(accessToken!, {
        code: code.trim(),
        name: name.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "suppliers"] });
      setCode("");
      setName("");
      setEmail("");
      setPhone("");
      setDrawerOpen(false);
      setFeedback({ kind: "ok", text: "Supplier created." });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not create supplier.",
      }),
  });

  const toggleMutation = useMutation({
    mutationFn: (item: WorkspaceSupplierItem) =>
      updateWorkspaceSupplier(accessToken!, item.id, { is_active: !item.is_active }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "suppliers"] });
      setFeedback({ kind: "ok", text: "Supplier status updated." });
    },
  });

  const columns = useMemo<DataTableColumn<WorkspaceSupplierItem>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#16261e]">{row.original.code}</span>
        ),
      },
      { accessorKey: "name", header: "Supplier name" },
      { accessorKey: "email", header: "Email" },
      { accessorKey: "phone", header: "Phone" },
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
              cell: ({ row }: { row: { original: WorkspaceSupplierItem } }) => (
                <button
                  type="button"
                  disabled={toggleMutation.isPending}
                  onClick={() => toggleMutation.mutate(row.original)}
                  className="rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-medium text-[#16261e] hover:bg-[#f5f8f6]"
                >
                  {row.original.is_active ? "Deactivate" : "Activate"}
                </button>
              ),
            },
          ]
        : []),
    ],
    [canWrite, toggleMutation.isPending]
  );

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Suppliers"
        subtitle="Manage branch vendors and open accounts payable balances."
        actions={
          canWrite ? (
            <Button onClick={() => setDrawerOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              New supplier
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
        <div className="mb-4 flex items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="Search by supplier code, name, or email..."
              className="pl-9"
            />
          </div>
        </div>
        <DataTable
          columns={columns}
          data={query.data?.suppliers ?? []}
          loading={query.isLoading}
          emptyTitle="No suppliers found"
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
              <h2 className="text-lg font-bold text-[#16261e]">New supplier</h2>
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
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Supplier code</label>
                <Input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="SUP-001" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Supplier name</label>
                <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Lanka Distributors" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Email</label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Phone</label>
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? "Saving..." : "Create supplier"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
