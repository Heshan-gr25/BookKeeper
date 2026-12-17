"use client";

import { BranchDialog } from "@/components/branch/branch-dialog";
import { Lock, Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { optionalCreditLimitSchema } from "@/lib/validation/schemas";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { getNextDocumentNumber } from "@/lib/api/workspace";
import {
  useCreateWorkspaceCustomerMutation,
  useUpdateWorkspaceCustomerMutation,
  useWorkspaceCustomers,
} from "@/hooks/use-workspace-queries";
import type { WorkspaceCustomerItem } from "@/lib/api/types";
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

export default function CustomersPage() {
  const { accessToken, user } = useWorkspaceSession();
  const perms = user?.permissions ?? [];
  const canWrite =
    perms.includes("sales:write") ||
    perms.includes("journal:write") ||
    perms.includes("customers:manage");

  const filters = useLedgerFilters();
  const { offset, search } = filters;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<WorkspaceCustomerItem | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const creditForm = useForm({ defaultValues: { credit_limit: "" } });

  const openCreateModal = () => {
    setEditingCustomer(null);
    setCode("");
    setName("");
    setEmail("");
    setPhone("");
    creditForm.reset({ credit_limit: "" });
    setDrawerOpen(true);
  };

  const openEditModal = (item: WorkspaceCustomerItem) => {
    setEditingCustomer(item);
    setCode(item.code);
    setName(item.name);
    setEmail(item.email ?? "");
    setPhone(item.phone ?? "");
    creditForm.reset({ credit_limit: item.credit_limit ?? "" });
    setDrawerOpen(true);
  };
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const query = useWorkspaceCustomers(accessToken, {
    limit: PAGE_SIZE,
    offset,
    search: search || undefined,
    status: filters.status || undefined,
  });
  const createMutation = useCreateWorkspaceCustomerMutation(accessToken);
  const updateMutation = useUpdateWorkspaceCustomerMutation(accessToken);
  const nextCodeQuery = useQuery({
    queryKey: ["workspace", "next-sequence", "customer"],
    queryFn: () => getNextDocumentNumber(accessToken!, "customer"),
    enabled: Boolean(accessToken && drawerOpen),
  });

  const canEditCredit = user?.permissions?.includes("customers:credit_limit") ?? false;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsedCredit = optionalCreditLimitSchema.safeParse(creditForm.getValues().credit_limit);
    if (!parsedCredit.success) { creditForm.setError("credit_limit", { message: parsedCredit.error.issues[0].message }); return; }
    const creditLimit = parsedCredit.data;
    try {
      if (editingCustomer) {
        await updateMutation.mutateAsync({
          customerId: editingCustomer.id,
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          ...(canEditCredit ? { credit_limit: creditLimit } : {}),
        });
        setFeedback({ kind: "ok", text: `Updated ${name.trim()}.` });
      } else {
        await createMutation.mutateAsync({
          code: "",
          name: name.trim(),
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          ...(canEditCredit ? { credit_limit: creditLimit } : {}),
        });
        setFeedback({ kind: "ok", text: "Customer created." });
      }
      setEditingCustomer(null);
      setCode("");
      setName("");
      setEmail("");
      setPhone("");
      creditForm.reset({ credit_limit: "" });
      setDrawerOpen(false);
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not save customer.",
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
          <span className="font-mono text-xs font-semibold text-[#16261e]">
            {row.original.code}
          </span>
        ),
      },
      { accessorKey: "name", header: "Customer name" },
      { accessorKey: "email", header: "Email" },
      { accessorKey: "phone", header: "Phone" },
      {
        accessorKey: "credit_limit",
        align: "right",
        header: "Credit limit",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {row.original.credit_limit === null ? "No limit" : financialValue(row.original.credit_limit)}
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
        accessorKey: "open_invoices",
        header: "Open invoices",
        cell: ({ row }) => row.original.open_invoices ?? "Unavailable",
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
              cell: ({ row }: { row: { original: WorkspaceCustomerItem } }) => (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={"Edit " + row.original.code}
                    disabled={updateMutation.isPending}
                    onClick={() => openEditModal(row.original)}
                    className="rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-medium text-[#16261e] hover:border-[#07865e] hover:bg-[#f5f8f6] hover:text-[#07865e] disabled:opacity-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    aria-label={
                      (row.original.is_active ? "Deactivate " : "Activate ") +
                      row.original.code
                    }
                    disabled={updateMutation.isPending}
                    onClick={() => handleToggleActive(row.original)}
                    className="rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-medium text-[#16261e] hover:bg-[#f5f8f6] disabled:opacity-50"
                  >
                    {row.original.is_active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              ),
            },
          ]
        : []),
    ],
    [canWrite, updateMutation.isPending],
  );

  const pagination = query.data?.pagination;

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5 [overflow-wrap:anywhere]">
      <PageHeader
        title="Customers"
        subtitle="Manage branch customers, credit limits, and open receivable exposure."
        actions={
          canWrite ? (
            <Button
              variant="primary"
              onClick={() => {
                setFeedback(null);
                setDrawerOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              New customer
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
          label="customers"
          searchLabel="Search by customer code or name"
          filters={filters}
          options={[
            { value: "", label: "All statuses" },
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
          ]}
          detailTitle="Customer details"
          columns={columns}
          rows={query.data?.customers ?? []}
          page={pagination}
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      </Card>

      <BranchDialog
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setEditingCustomer(null);
        }}
        title={editingCustomer ? `Edit ${editingCustomer.name}` : "New customer"}
        subtitle={
          editingCustomer
            ? `Update contact details and credit limit for ${editingCustomer.code}.`
            : "Add a customer profile for invoicing and statements."
        }
      >
        <form onSubmit={handleSave} className="space-y-4">
          {feedback?.kind === "err" && (
            <p role="alert" className="text-sm">
              {feedback.text}
            </p>
          )}
          <p className="text-xs text-[#6b7d73]">
            Fields marked * are required. Email and phone number are optional.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className="mb-1 block text-xs font-semibold text-[#4a5c53]">
                Customer code
              </span>
              <div className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-[#e3ece7] bg-[#f5f8f6] px-3 text-xs text-[#4a5c53]">
                <span className="font-mono font-semibold text-[#16261e]">
                  {editingCustomer ? editingCustomer.code : (nextCodeQuery.data?.next_number ?? "Loading...")}
                </span>
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#056b4b]" />
              </div>
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="creditLimit"
              >
                Credit limit (LKR, optional)
              </label>
              <Input
                id="creditLimit"
                inputMode="decimal"
                placeholder="No limit"
                disabled={!canEditCredit}
                {...creditForm.register("credit_limit")}
              />
              <p className="mt-1 text-xs text-[#6b7d73]">Blank means no limit. Zero prevents credit sales when limits are enforced.</p>
              {creditForm.formState.errors.credit_limit && <p role="alert" className="text-xs text-red-700">{creditForm.formState.errors.credit_limit.message}</p>}
            </div>
          </div>
          <div>
            <label
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
              htmlFor="name"
            >
              Customer name *
            </label>
            <Input
              id="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Serendib Traders (Pvt) Ltd"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="email"
              >
                Email <span className="font-normal text-[#829089]">(optional)</span>
              </label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="accounts@customer.lk"
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="phone"
              >
                Phone number <span className="font-normal text-[#829089]">(optional)</span>
              </label>
              <Input
                id="phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+94 77 123 4567"
              />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 pt-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setDrawerOpen(false);
                setEditingCustomer(null);
              }}
              className="h-11 sm:h-auto"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createMutation.isPending || updateMutation.isPending}
              className="h-11 sm:h-auto"
            >
              {createMutation.isPending || updateMutation.isPending
                ? "Saving..."
                : editingCustomer
                  ? "Save changes"
                  : "Create customer"}
            </Button>
          </div>
        </form>
      </BranchDialog>
    </div>
  );
}
