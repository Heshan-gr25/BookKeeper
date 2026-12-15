"use client";

import Link from "next/link";
import { CreditCard, Plus, Search, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import {
  useAdminFirms,
  useCreateFirmMutation,
  useUpdateTenantStatusMutation,
} from "@/hooks/use-admin-queries";
import type { AuthTenant } from "@/lib/api/types";
import { onboardFirmSchema, type OnboardFirmFormValues } from "@/lib/validation/schemas";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";

interface AdminFirmsPanelProps {
  accessToken: string;
  onNotify: (message: string, isError?: boolean) => void;
}

export function AdminFirmsPanel({ accessToken, onNotify }: AdminFirmsPanelProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showOnboard, setShowOnboard] = useState(false);

  const firmsQuery = useAdminFirms(accessToken);
  const createFirm = useCreateFirmMutation(accessToken);
  const updateStatus = useUpdateTenantStatusMutation(accessToken);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<OnboardFirmFormValues>({
    defaultValues: { companyName: "", domain: "", email: "", password: "" },
  });

  const filteredFirms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (firmsQuery.data?.firms ?? []).filter((f) => {
      if (statusFilter !== "all" && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        (f.domain ?? "").toLowerCase().includes(q)
      );
    });
  }, [firmsQuery.data?.firms, search, statusFilter]);

  async function onSubmitFirm(values: OnboardFirmFormValues) {
    const parsed = onboardFirmSchema.safeParse({
      ...values,
      domain: values.domain.trim().toLowerCase(),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof OnboardFirmFormValues | undefined;
        if (field) setError(field, { message: issue.message });
      }
      return;
    }
    try {
      const res = await createFirm.mutateAsync(parsed.data);
      onNotify(`Onboarded ${res.tenant.name} (${res.tenant.domain}).`);
      reset();
      setShowOnboard(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to onboard firm.", true);
    }
  }

  const columns = useMemo<DataTableColumn<AuthTenant>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Firm",
        cell: ({ row }) => (
          <div>
            <Link
              href={`/admin/firms/inspect?id=${row.original.id}`}
              className="font-semibold text-[#16261e] transition-colors hover:text-[#07865e] hover:underline"
            >
              {row.original.name}
            </Link>
            <p className="text-xs text-[#6b7d73]">{row.original.domain ?? "—"}</p>
          </div>
        ),
      },
      {
        accessorKey: "type",
        header: "Type",
        cell: ({ row }) => <span className="capitalize text-[#6b7d73]">{row.original.type}</span>,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: "actions",
        header: "Access",
        enableSorting: false,
        cell: ({ row }) => {
          const isSuspended = row.original.status === "suspended";
          const nextStatus = isSuspended ? "active" : "suspended";
          return (
            <div className="flex items-center gap-2">
              <Link
                href={`/admin/users?tenant=${row.original.id}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-[#dce5e0] bg-white px-3 text-xs font-medium text-[#1b2b25] transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#f5f8f6] active:scale-[0.97]"
              >
                <Users className="h-3.5 w-3.5 text-[#07865e]" />
                Users
              </Link>
              <Link
                href={`/admin/subscriptions?tenant=${row.original.id}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-[#dce5e0] bg-white px-3 text-xs font-medium text-[#1b2b25] transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-[#f5f8f6] active:scale-[0.97]"
              >
                <CreditCard className="h-3.5 w-3.5 text-[#07865e]" />
                Billing
              </Link>
              <Button
                size="sm"
                variant={isSuspended ? "secondary" : "danger"}
                disabled={updateStatus.isPending}
                onClick={async () => {
                  try {
                    await updateStatus.mutateAsync({
                      tenantId: row.original.id,
                      status: nextStatus,
                    });
                    onNotify(`${row.original.name} marked ${nextStatus}.`);
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : "Failed to update firm.", true);
                  }
                }}
              >
                {isSuspended ? "Reactivate" : "Suspend"}
              </Button>
            </div>
          );
        },
      },
    ],
    [onNotify, updateStatus]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Registered firms"
        subtitle="Onboard new Sri Lankan accounting firms, assign initial firm administrators, and control tenant access."
        actions={
          <Button variant="primary" onClick={() => setShowOnboard((prev) => !prev)}>
            {showOnboard ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showOnboard ? "Close form" : "Onboard firm"}
          </Button>
        }
      />

      {showOnboard && (
        <Card>
          <h2 className="text-sm font-semibold text-[#16261e]">Onboard a new firm</h2>
          <p className="mt-0.5 text-xs text-[#6b7d73]">
            Creates the firm tenant and its initial Firm Administrator account.
          </p>
          <form
            onSubmit={handleSubmit(onSubmitFirm)}
            className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2"
            noValidate
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#16261e]">Company name</label>
              <Input placeholder="Serendib Accounting Partners" {...register("companyName")} />
              {errors.companyName && <p className="mt-1 text-xs text-[#b91c1c]">{errors.companyName.message}</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#16261e]">Tenant domain</label>
              <Input placeholder="serendib-partners" {...register("domain")} />
              {errors.domain && <p className="mt-1 text-xs text-[#b91c1c]">{errors.domain.message}</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#16261e]">Initial admin email</label>
              <Input type="email" placeholder="admin@serendib.lk" {...register("email")} />
              {errors.email && <p className="mt-1 text-xs text-[#b91c1c]">{errors.email.message}</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#16261e]">Temporary password</label>
              <Input type="password" placeholder="Minimum 8 characters" {...register("password")} />
              {errors.password && <p className="mt-1 text-xs text-[#b91c1c]">{errors.password.message}</p>}
            </div>
            <div className="flex justify-end gap-2 md:col-span-2">
              <Button variant="secondary" onClick={() => setShowOnboard(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={createFirm.isPending}>
                {createFirm.isPending ? "Onboarding..." : "Create firm"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search firms by name or domain..."
              className="pl-9"
            />
          </div>
          <div className="w-[180px]">
            <CustomSelect
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "all", label: "All statuses" },
                { value: "active", label: "Active" },
                { value: "suspended", label: "Suspended" },
                { value: "inactive", label: "Inactive" },
              ]}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredFirms}
          loading={firmsQuery.isLoading}
          emptyTitle="No matching firms"
          emptyDescription="Onboard a new firm or clear your search filters."
        />
      </Card>
    </div>
  );
}
