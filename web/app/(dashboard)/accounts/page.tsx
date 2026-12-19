"use client";

import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCreateWorkspaceAccountMutation,
  useUpdateWorkspaceAccountMutation,
  useWorkspaceAccounts,
} from "@/hooks/use-workspace-queries";
import type { WorkspaceAccountItem } from "@/lib/api/types";
import type { CreateAccountPayload } from "@/lib/api/workspace";
import {
  LedgerFilters,
  LedgerRecords,
  useLedgerFilters,
} from "@/components/branch/ledger-records";
import type { DataTableColumn } from "@/components/ui/data-table";
import {
  Button,
  Card,
  Input,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { financialValue } from "@/features/workspace/branch-books";

const PAGE_SIZE = 25;

export default function AccountsPage() {
  const { accessToken, user } = useWorkspaceSession();
  const canWrite =
    (user?.permissions?.includes("journal:write") ||
      user?.permissions?.includes("accounts:manage")) ??
    false;

  const [typeFilter, setTypeFilter] = useState("");
  const filters = useLedgerFilters();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [accountType, setAccountType] =
    useState<CreateAccountPayload["type"]>("asset");
  const [openingBalance, setOpeningBalance] = useState("0.00");
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const query = useWorkspaceAccounts(accessToken, {
    limit: PAGE_SIZE,
    offset: filters.offset,
    search: filters.search || undefined,
    status: filters.status || undefined,
  });

  const createMutation = useCreateWorkspaceAccountMutation(accessToken);
  const updateMutation = useUpdateWorkspaceAccountMutation(accessToken);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await createMutation.mutateAsync({
        code: code.trim(),
        name: name.trim(),
        type: accountType,
        opening_balance: openingBalance.trim() || "0.00",
      });
      setCode("");
      setName("");
      setOpeningBalance("0.00");
      setDrawerOpen(false);
      setFeedback({ kind: "ok", text: "Account created." });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not create account.",
      });
    }
  };

  const handleToggleActive = async (item: WorkspaceAccountItem) => {
    setFeedback(null);
    try {
      await updateMutation.mutateAsync({
        accountId: item.id,
        is_active: !item.is_active,
      });
      setFeedback({
        kind: "ok",
        text: `${item.code} ${item.is_active ? "deactivated" : "activated"}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not update account.",
      });
    }
  };

  const columns = useMemo<DataTableColumn<WorkspaceAccountItem>[]>(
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
      { accessorKey: "name", header: "Account name" },
      {
        accessorKey: "type",
        header: "Type",
        cell: ({ row }) => (
          <span className="capitalize text-[#4a5c53]">{row.original.type}</span>
        ),
      },
      {
        accessorKey: "opening_balance",
        header: "Opening balance",
        align: "right",
        cell: ({ row }) => (
          <span className="font-mono text-xs text-[#4a5c53]">
            {financialValue(row.original.opening_balance)}
          </span>
        ),
      },
      {
        accessorKey: "current_balance",
        header: "Current balance",
        align: "right",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-[#16261e]">
            {financialValue(
              row.original.current_balance ?? row.original.opening_balance,
            )}
          </span>
        ),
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
              cell: ({ row }: { row: { original: WorkspaceAccountItem } }) => (
                <button
                  type="button"
                  disabled={updateMutation.isPending}
                  aria-label={
                    (row.original.is_active ? "Deactivate " : "Activate ") +
                    row.original.code
                  }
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
    [canWrite, updateMutation.isPending],
  );

  const pagination = query.data?.pagination;

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5 [overflow-wrap:anywhere]">
      <PageHeader
        title="Chart of accounts"
        subtitle="Manage branch posting accounts used by journal entries and financial reports."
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
              New account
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
        <LedgerFilters
          filters={filters}
          statusLabel="Account status"
          label="Search by account code or name"
          options={[
            { value: "", label: "All statuses" },
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
          ]}
          extraActive={!!typeFilter}
          onClear={() => setTypeFilter("")}
        >
          <div className="min-w-0 flex-[1_1_12rem] space-y-1.5">
            <span className="block">Type on this page</span>
            <CustomSelect
              variant="form"
              ariaLabel="Type on this page"
              value={typeFilter}
              onChange={setTypeFilter}
              options={[
                { value: "", label: "All types" },
                { value: "asset", label: "Asset" },
                { value: "liability", label: "Liability" },
                { value: "equity", label: "Equity" },
                { value: "income", label: "Income" },
                { value: "expense", label: "Expense" },
                { value: "cogs", label: "COGS" },
              ]}
            />
          </div>
        </LedgerFilters>
        <LedgerRecords
          amount={(row) => row.current_balance ?? row.opening_balance}
          columns={columns}
          rows={(query.data?.accounts ?? []).filter(
            (account) => !typeFilter || account.type === typeFilter,
          )}
          label="accounts"
          loading={query.isLoading || filters.search !== filters.text}
          error={query.error}
          retry={() => void query.refetch()}
          filtered={Boolean(filters.search || filters.status || typeFilter)}
          page={pagination}
          onPage={filters.setOffset}
          pageFilter={!!typeFilter}
          emptyAction={
            !filters.search && !filters.status && !typeFilter && canWrite ? (
              <Button
                variant="primary"
                onClick={() => {
                  setFeedback(null);
                  setDrawerOpen(true);
                }}
              >
                <Plus className="h-4 w-4" /> New account
              </Button>
            ) : undefined
          }
        />
      </Card>

      <ResponsiveModal
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="New posting account"
        subtitle="Add an account to your chart of accounts."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {feedback?.kind === "err" && (
            <p role="alert" className="text-sm [overflow-wrap:anywhere]">
              {feedback.text}
            </p>
          )}
          <div>
            <label
              htmlFor="code"
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
            >
              Account code
            </label>
            <Input
              id="code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. 1050"
            />
          </div>
          <div>
            <label
              htmlFor="name"
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
            >
              Account name
            </label>
            <Input
              id="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Commercial Bank Current"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">
              Account type
            </label>
            <CustomSelect
              ariaLabel="Account type"
              variant="form"
              value={accountType}
              onChange={(val) =>
                setAccountType(val as CreateAccountPayload["type"])
              }
              options={[
                { value: "asset", label: "Asset" },
                { value: "liability", label: "Liability" },
                { value: "equity", label: "Equity" },
                { value: "income", label: "Income" },
                { value: "expense", label: "Expense" },
                { value: "cogs", label: "COGS" },
              ]}
            />
          </div>
          <div>
            <label
              htmlFor="openingBalance"
              className="mb-1 block text-xs font-semibold text-[#4a5c53]"
            >
              Opening balance (LKR)
            </label>
            <Input
              id="openingBalance"
              type="number"
              step="0.01"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
            />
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
            <Button
              type="submit"
              disabled={createMutation.isPending}
              className="h-11 sm:h-auto"
            >
              {createMutation.isPending ? "Saving..." : "Create account"}
            </Button>
          </div>
        </form>
      </ResponsiveModal>
    </div>
  );
}
