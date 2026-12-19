"use client";

import { BranchDialog } from "@/components/branch/branch-dialog";
import { Lock, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  createWorkspaceSupplier,
  getNextDocumentNumber,
  listWorkspaceSuppliers,
  updateWorkspaceSupplier,
  type WorkspaceSupplierItem,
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
import { financialValue } from "@/features/workspace/branch-books";

const PAGE_SIZE = 25;

export default function SuppliersPage() {
  const { accessToken, user } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const canWrite = user?.permissions?.includes("journal:write") ?? false;

  const filters = useLedgerFilters();
  const { offset, search } = filters;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const query = useQuery({
    queryKey: [
      "workspace",
      "suppliers",
      { limit: PAGE_SIZE, offset, search, status: filters.status },
    ],
    queryFn: () =>
      listWorkspaceSuppliers(accessToken!, {
        limit: PAGE_SIZE,
        offset,
        search: search || undefined,
        status: filters.status || undefined,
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
      updateWorkspaceSupplier(accessToken!, item.id, {
        is_active: !item.is_active,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "suppliers"] });
      setFeedback({ kind: "ok", text: "Supplier status updated." });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err.message || "Could not update supplier.",
      }),
  });

  const columns = useMemo<DataTableColumn<WorkspaceSupplierItem>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#16261e]">
            {row.original.code}
          </span>
        ),
      },
      { accessorKey: "name", header: "Supplier name" },
      { accessorKey: "email", header: "Email" },
      { accessorKey: "phone", header: "Phone" },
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
        accessorKey: "open_bills",
        header: "Open bills",
        cell: ({ row }) => row.original.open_bills ?? "Unavailable",
      },
      {
        accessorKey: "is_active",
        header: "Status",
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.is_active ? "active" : "inactive"}
          />
        ),
      },
      ...(canWrite
        ? [
            {
              id: "actions",
              header: "Actions",
              cell: ({ row }: { row: { original: WorkspaceSupplierItem } }) => (
                <button
                  type="button"
                  aria-label={
                    (row.original.is_active ? "Deactivate " : "Activate ") +
                    row.original.code
                  }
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
    [canWrite, toggleMutation.isPending],
  );

  const nextCodeQuery = useQuery({
    queryKey: ["workspace", "next-sequence", "supplier"],
    queryFn: () => getNextDocumentNumber(accessToken!, "supplier"),
    enabled: Boolean(accessToken && drawerOpen),
  });

  const pagination = query.data?.pagination;

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5 [overflow-wrap:anywhere]">
      <PageHeader
        title="Suppliers"
        subtitle="Manage branch vendors and open accounts payable balances."
        actions={
          canWrite ? (
            <Button
              onClick={() => {
                setFeedback(null);
                setDrawerOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              New supplier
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
          label="suppliers"
          searchLabel="Search by supplier code, name or email"
          filters={filters}
          options={[
            { value: "", label: "All statuses" },
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
          ]}
          detailTitle="Supplier details"
          columns={columns}
          rows={query.data?.suppliers ?? []}
          page={pagination}
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      </Card>

      <BranchDialog
        title="New supplier"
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
            <span className="mb-1 block text-xs font-semibold text-[#4a5c53]">
              Supplier code
            </span>
            <div className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-[#e3ece7] bg-[#f5f8f6] px-3 text-xs text-[#4a5c53]">
              <span className="font-mono font-semibold text-[#16261e]">
                {nextCodeQuery.data?.next_number ?? "Loading..."}
              </span>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#056b4b]" />
            </div>
          </div>
          <div>
            <label
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
              htmlFor="name"
            >
              Supplier name *
            </label>
            <Input
              id="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Lanka Distributors"
            />
          </div>
          <div>
            <label
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
              htmlFor="email"
            >
              Email
            </label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
              htmlFor="phone"
            >
              Phone
            </label>
            <Input
              id="phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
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
              {createMutation.isPending ? "Saving..." : "Create supplier"}
            </Button>
          </div>
        </form>
      </BranchDialog>
    </div>
  );
}
