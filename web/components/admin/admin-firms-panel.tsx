"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import {
  useAdminFirms,
  useCreateFirmMutation,
  useUpdateTenantStatusMutation,
} from "@/hooks/use-admin-queries";
import type { AuthTenant } from "@/lib/api/types";
import {
  generateCompliantPassword,
  onboardFirmSchema,
  type OnboardFirmFormValues,
} from "@/lib/validation/schemas";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { PasswordStrengthChecklist } from "@/components/ui/password-strength";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";

interface AdminFirmsPanelProps {
  accessToken: string;
  onNotify: (message: string, isError?: boolean) => void;
}

function getInitials(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "F";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function slugifyDomain(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export function AdminFirmsPanel({ accessToken, onNotify }: AdminFirmsPanelProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "suspended">("all");
  const [showOnboard, setShowOnboard] = useState(false);
  const [setupStructure, setSetupStructure] = useState(true);
  const [maxBusinesses, setMaxBusinesses] = useState("3");
  const [maxBranches, setMaxBranches] = useState("10");
  const [maxUsers, setMaxUsers] = useState("25");
  const [businesses, setBusinesses] = useState<{ name: string; branches: string[] }[]>([
    { name: "", branches: ["Main Branch"] },
  ]);
  const [showPassword, setShowPassword] = useState(false);
  const [domainTouched, setDomainTouched] = useState(false);
  const [confirmSuspendId, setConfirmSuspendId] = useState<string | null>(null);

  const firmsQuery = useAdminFirms(accessToken);
  const createFirm = useCreateFirmMutation(accessToken);
  const updateStatus = useUpdateTenantStatusMutation(accessToken);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm<OnboardFirmFormValues>({
    defaultValues: { companyName: "", domain: "", email: "", password: "" },
  });
  const watchedPassword = watch("password");

  const allFirms = firmsQuery.data?.firms ?? [];

  const counts = useMemo(() => {
    let active = 0;
    let suspended = 0;
    for (const f of allFirms) {
      if (f.status === "suspended") suspended += 1;
      else if (f.status === "active") active += 1;
    }
    return { total: allFirms.length, active, suspended };
  }, [allFirms]);

  const filteredFirms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allFirms.filter((f) => {
      if (statusFilter !== "all" && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        (f.domain ?? "").toLowerCase().includes(q)
      );
    });
  }, [allFirms, search, statusFilter]);

  function openOnboardDrawer() {
    reset({ companyName: "", domain: "", email: "", password: "" });
    setDomainTouched(false);
    setShowPassword(false);
    setSetupStructure(true);
    setMaxBusinesses("3");
    setMaxBranches("10");
    setMaxUsers("25");
    setBusinesses([{ name: "", branches: ["Main Branch"] }]);
    setShowOnboard(true);
  }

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
      const cleanBusinesses = setupStructure
        ? businesses
            .map((b) => ({
              name: b.name.trim(),
              branches: b.branches.map((br) => br.trim()).filter(Boolean),
            }))
            .filter((b) => b.name.length > 0)
        : [];
      const res = await createFirm.mutateAsync({
        ...parsed.data,
        businesses: cleanBusinesses,
        maxBusinesses: maxBusinesses.trim() ? Number(maxBusinesses) : undefined,
        maxBranches: maxBranches.trim() ? Number(maxBranches) : undefined,
        maxUsers: maxUsers.trim() ? Number(maxUsers) : undefined,
      });
      onNotify(
        cleanBusinesses.length > 0
          ? `Onboarded ${res.tenant.name} with ${cleanBusinesses.length} business(es).`
          : `Onboarded ${res.tenant.name} (${res.tenant.domain}).`,
      );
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
        cell: ({ row }) => {
          const firm = row.original;
          const isSuspended = firm.status === "suspended";
          return (
            <Link
              href={`/admin/firms/inspect?id=${firm.id}`}
              className="group flex items-center gap-3 no-underline"
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold tracking-tight transition-colors ${
                  isSuspended
                    ? "bg-[#fef2f2] text-[#b91c1c]"
                    : "bg-[#e9f6ef] text-[#056b4b] group-hover:bg-[#07865e] group-hover:text-white"
                }`}
              >
                {getInitials(firm.name)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-[#16261e] transition-colors group-hover:text-[#07865e]">
                  <span className="truncate">{firm.name}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
                </div>
              </div>
            </Link>
          );
        },
      },
      {
        accessorKey: "domain",
        header: "Domain",
        cell: ({ row }) => (
          <code className="rounded-md border border-[#e6eeea] bg-[#f7faf8] px-2 py-0.5 font-mono text-xs text-[#2b3d33]">
            {row.original.domain ?? "—"}
          </code>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: "actions",
        header: "Actions",
        align: "right",
        enableSorting: false,
        cell: ({ row }) => {
          const firm = row.original;
          const isSuspended = firm.status === "suspended";
          const nextStatus = isSuspended ? "active" : "suspended";
          const isConfirming = confirmSuspendId === firm.id;

          if (isConfirming) {
            return (
              <div className="flex items-center justify-end gap-2">
                <span className="text-xs font-semibold text-[#991b1b]">Suspend firm?</span>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={updateStatus.isPending}
                  onClick={async () => {
                    try {
                      await updateStatus.mutateAsync({
                        tenantId: firm.id,
                        status: "suspended",
                      });
                      setConfirmSuspendId(null);
                      onNotify(`${firm.name} suspended.`);
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : "Failed to suspend firm.", true);
                    }
                  }}
                >
                  Confirm
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setConfirmSuspendId(null)}
                >
                  Cancel
                </Button>
              </div>
            );
          }

          return (
            <div className="inline-flex items-center justify-end gap-2">
              <Link
                href={`/admin/firms/inspect?id=${firm.id}`}
                className="inline-flex h-8 w-[84px] items-center justify-center gap-1 rounded-[9px] border border-[#b7e1cd] bg-[#e9f6ef] px-2.5 text-xs font-semibold text-[#056b4b] no-underline transition-all duration-150 hover:border-[#07865e] hover:bg-[#07865e] hover:text-white active:scale-[0.97]"
              >
                Inspect
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              </Link>
              <Link
                href={`/admin/users?tenant=${firm.id}`}
                className="inline-flex h-8 w-[76px] items-center justify-center gap-1.5 rounded-[9px] border border-[#d4dfd9] bg-white px-2.5 text-xs font-semibold text-[#16261e] no-underline transition-all duration-150 hover:border-[#07865e]/50 hover:bg-[#f5f8f6] active:scale-[0.97]"
              >
                <Users className="h-3.5 w-3.5 shrink-0 text-[#07865e]" />
                Users
              </Link>
              <Link
                href={`/admin/subscriptions/manage?tenant=${firm.id}`}
                className="inline-flex h-8 w-[80px] items-center justify-center gap-1.5 rounded-[9px] border border-[#d4dfd9] bg-white px-2.5 text-xs font-semibold text-[#16261e] no-underline transition-all duration-150 hover:border-[#07865e]/50 hover:bg-[#f5f8f6] active:scale-[0.97]"
              >
                <CreditCard className="h-3.5 w-3.5 shrink-0 text-[#07865e]" />
                Billing
              </Link>
              <span className="h-4 w-px bg-[#e4ece7]" aria-hidden="true" />
              <Button
                size="sm"
                variant={isSuspended ? "secondary" : "danger"}
                className="w-[96px] justify-center"
                disabled={updateStatus.isPending}
                onClick={async () => {
                  if (!isSuspended) {
                    setConfirmSuspendId(firm.id);
                    return;
                  }
                  try {
                    await updateStatus.mutateAsync({
                      tenantId: firm.id,
                      status: nextStatus,
                    });
                    onNotify(`${firm.name} reactivated.`);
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
    [confirmSuspendId, onNotify, updateStatus]
  );

  const filterPills: Array<{ id: "all" | "active" | "suspended"; label: string; count: number }> = [
    { id: "all", label: "All", count: counts.total },
    { id: "active", label: "Active", count: counts.active },
    { id: "suspended", label: "Suspended", count: counts.suspended },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Registered Firms"
        subtitle="Onboard accounting firms, inspect their businesses and branches, and control tenant access."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void firmsQuery.refetch()}
              disabled={firmsQuery.isFetching}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${firmsQuery.isFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button variant="primary" onClick={openOnboardDrawer}>
              <Plus className="h-4 w-4" />
              Onboard Firm
            </Button>
          </div>
        }
      />

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Total Firms</span>
            <Building2 className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#16261e]">
            {firmsQuery.isLoading ? "…" : counts.total}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">
            Registered multi-tenant organizations
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Active Firms</span>
            <CheckCircle2 className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#07865e]">
            {firmsQuery.isLoading ? "…" : counts.active}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">
            {counts.total > 0
              ? `${Math.round((counts.active / counts.total) * 100)}% operational`
              : "No firms onboarded yet"}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Suspended</span>
            <PauseCircle
              className={`h-4 w-4 ${counts.suspended > 0 ? "text-[#dc2626]" : "text-[#829089]"}`}
            />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#16261e]">
            {firmsQuery.isLoading ? "…" : counts.suspended}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">
            Write access paused pending billing or review
          </div>
        </Card>
      </div>

      {/* Firms Directory Table Card */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#829089]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search firms by name or domain..."
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-[#e6eeea] bg-[#f7faf8] p-1">
            {filterPills.map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-0 px-3 py-1.5 text-xs font-semibold transition-all duration-150 ${
                    active
                      ? "bg-white text-[#16261e] shadow-xs"
                      : "bg-transparent text-[#6b7d73] hover:text-[#16261e]"
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                      active ? "bg-[#e9f6ef] text-[#056b4b]" : "bg-[#e8efeb] text-[#6b7d73]"
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredFirms}
          loading={firmsQuery.isLoading}
          emptyTitle="No matching firms"
          emptyDescription="Onboard a new firm or clear your search filters."
        />

        {!firmsQuery.isLoading && filteredFirms.length > 0 && (
          <div className="mt-3 flex items-center justify-between border-t border-[#f1f5f3] pt-3 text-xs text-[#829089]">
            <span>
              Showing <strong className="text-[#16261e]">{filteredFirms.length}</strong> of{" "}
              <strong className="text-[#16261e]">{counts.total}</strong> firms
            </span>
            <span>Click any firm row to inspect Businesses &amp; Branches</span>
          </div>
        )}
      </Card>

      {/* Onboard Firm Modal / Bottom Sheet */}
      <ResponsiveModal
        open={showOnboard}
        onClose={() => setShowOnboard(false)}
        title="Onboard New Firm"
        subtitle="Creates the firm tenant and provisions its initial Firm Administrator account."
        maxWidthClassName="md:max-w-[560px]"
      >
        <form onSubmit={handleSubmit(onSubmitFirm)} className="space-y-4" noValidate>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#16261e]">
              Company Name
            </label>
            <Input
              placeholder="Serendib Accounting Partners"
              {...register("companyName", {
                onChange: (e) => {
                  if (!domainTouched) {
                    setValue("domain", slugifyDomain(e.target.value), { shouldValidate: false });
                  }
                },
              })}
            />
            {errors.companyName && (
              <p className="mt-1 text-xs text-[#b91c1c]">{errors.companyName.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#16261e]">
              Tenant Domain Slug
            </label>
            <Input
              placeholder="serendib-partners"
              className="font-mono text-xs"
              {...register("domain", {
                onChange: () => setDomainTouched(true),
              })}
            />
            <p className="mt-1 text-[11px] text-[#829089]">
              Staff enter this domain when signing in (lowercase letters, numbers, hyphens).
            </p>
            {errors.domain && (
              <p className="mt-1 text-xs text-[#b91c1c]">{errors.domain.message}</p>
            )}
          </div>

          <div className="border-t border-[#eef3f0] pt-4">
            <div className="mb-3 text-xs font-bold uppercase tracking-wider text-[#07865e]">
              Initial Firm Administrator
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#16261e]">
                  Admin Email Address
                </label>
                <Input type="email" placeholder="admin@serendib.lk" {...register("email")} />
                {errors.email && (
                  <p className="mt-1 text-xs text-[#b91c1c]">{errors.email.message}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#16261e]">
                    Temporary Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const pw = generateCompliantPassword();
                      setValue("password", pw, { shouldValidate: true });
                      setShowPassword(true);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-semibold text-[#07865e] hover:underline"
                  >
                    <Sparkles className="h-3 w-3" />
                    Generate strong password
                  </button>
                </div>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="Minimum 8 characters"
                    className="pr-10 font-mono text-xs"
                    {...register("password")}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer border-0 bg-transparent p-1 text-[#6b7d73]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <PasswordStrengthChecklist password={watchedPassword ?? ""} />
                <p className="mt-1 text-[11px] text-[#829089]">
                  The Firm Admin will be prompted to set their own private password on first login.
                </p>
                {errors.password && (
                  <p className="mt-1 text-xs text-[#b91c1c]">{errors.password.message}</p>
                )}
              </div>
            </div>
          </div>

          {/* Negotiated Contract / Plan Quota Limits */}
          <div className="space-y-2.5 rounded-xl border border-[#e3ece7] bg-[#f8fbf9] p-4">
            <div>
              <p className="text-xs font-bold text-[#16261e]">
                Contract &amp; Quota Limits
              </p>
              <p className="text-[11px] text-[#6b7d73]">
                Set maximum allowed businesses, branches, and users per the client&apos;s agreed plan. Leave blank for unlimited.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#4a5c53]">
                  Max businesses
                </label>
                <Input
                  type="number"
                  min="1"
                  placeholder="Unlimited"
                  value={maxBusinesses}
                  onChange={(e) => setMaxBusinesses(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#4a5c53]">
                  Max branches
                </label>
                <Input
                  type="number"
                  min="1"
                  placeholder="Unlimited"
                  value={maxBranches}
                  onChange={(e) => setMaxBranches(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#4a5c53]">
                  Max users
                </label>
                <Input
                  type="number"
                  min="1"
                  placeholder="Unlimited"
                  value={maxUsers}
                  onChange={(e) => setMaxUsers(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>
          </div>

          {/* Optional Initial Businesses & Branches Setup */}
          <div className="space-y-3 rounded-xl border border-[#e3ece7] bg-[#f8fbf9] p-4">
            <div className="flex items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#16261e]">
                <input
                  type="checkbox"
                  checked={setupStructure}
                  onChange={(e) => setSetupStructure(e.target.checked)}
                  className="h-4 w-4 accent-[#07865e]"
                />
                Set up initial Business &amp; Branches now
              </label>
              {setupStructure && (
                <button
                  type="button"
                  onClick={() =>
                    setBusinesses((prev) => [...prev, { name: "", branches: ["Main Branch"] }])
                  }
                  className="text-[11px] font-semibold text-[#056b4b] hover:underline"
                >
                  + Add business
                </button>
              )}
            </div>
            <p className="text-[11px] text-[#6b7d73]">
              Optional — you can also add more businesses or branches anytime after onboarding.
            </p>

            {setupStructure && (
              <div className="space-y-3 pt-1">
                {businesses.map((biz, bIdx) => (
                  <div
                    key={bIdx}
                    className="space-y-2.5 rounded-xl border border-[#dce6e0] bg-white p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-[#5c6f64]">
                        Business {bIdx + 1}
                      </span>
                      {businesses.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setBusinesses((prev) => prev.filter((_, i) => i !== bIdx))
                          }
                          className="text-[11px] font-semibold text-[#a32035] hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <Input
                      value={biz.name}
                      onChange={(e) =>
                        setBusinesses((prev) =>
                          prev.map((item, i) =>
                            i === bIdx ? { ...item, name: e.target.value } : item,
                          ),
                        )
                      }
                      placeholder="e.g. Serendib Retail (Pvt) Ltd"
                    />
                    <div className="space-y-1.5 pl-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#5c6f64]">
                          Branches / Locations
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setBusinesses((prev) =>
                              prev.map((item, i) =>
                                i === bIdx
                                  ? { ...item, branches: [...item.branches, ""] }
                                  : item,
                              ),
                            )
                          }
                          className="text-[11px] font-semibold text-[#056b4b] hover:underline"
                        >
                          + Add branch
                        </button>
                      </div>
                      {biz.branches.map((br, brIdx) => (
                        <div key={brIdx} className="flex items-center gap-2">
                          <Input
                            value={br}
                            onChange={(e) =>
                              setBusinesses((prev) =>
                                prev.map((item, i) =>
                                  i === bIdx
                                    ? {
                                        ...item,
                                        branches: item.branches.map((bName, j) =>
                                          j === brIdx ? e.target.value : bName,
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                            placeholder="e.g. Colombo Main Branch"
                          />
                          {biz.branches.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setBusinesses((prev) =>
                                  prev.map((item, i) =>
                                    i === bIdx
                                      ? {
                                          ...item,
                                          branches: item.branches.filter((_, j) => j !== brIdx),
                                        }
                                      : item,
                                  ),
                                )
                              }
                              className="shrink-0 text-xs font-semibold text-[#a32035] hover:underline"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#eef3f0] pt-4">
            <Button type="button" variant="secondary" onClick={() => setShowOnboard(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={createFirm.isPending}>
              {createFirm.isPending ? "Onboarding..." : "Create Firm"}
            </Button>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
}
