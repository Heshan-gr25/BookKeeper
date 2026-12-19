"use client";

import Link from "next/link";
import { ChequeNumberInput } from "./cheque-number-input";
import { canonicalChequeNumber, formatChequeNumber } from "@/lib/cheque-number";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useCheques, useChequeMutations } from "@/hooks/use-cheque-queries";
import { useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { getWorkspaceAccessState } from "@/lib/subscription-access";
import { cashOpeningDifference, colomboBusinessDate } from "@/lib/cash-opening";
import {
  receiveChequeSchema,
  chequeActionSchema,
} from "@/lib/validation/schemas";
import {
  canReceiveCheques,
  canManageCheques,
  chequeActions,
  chequeStatusLabel,
} from "@/features/workspace/cheque-actions";
import { financialValue } from "@/features/workspace/branch-books";
import type {
  ChequeItem,
  ChequeAction,
  ReceiveChequePayload,
} from "@/lib/api/cheques";
import {
  Button,
  Card,
  Input,
  PageHeader,
  LoadError,
  StatusBadge,
} from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { useToast } from "@/components/ui/toast-provider";
import { BranchDialog } from "./branch-dialog";
import { ChequeDetailDialog } from "./cheque-detail-dialog";
import { ChequeRecordSelector } from "./cheque-selectors";
import { useMutation } from "@tanstack/react-query";
import { exportCheques } from "@/lib/api/cheques";
import { preparePDFDownload, savePDF } from "@/lib/pdf-downloads";
import { chequeNextStep } from "@/features/workspace/cheque-actions";

export function ChequeRegister({ invoiceID = "" }: { invoiceID?: string }) {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const permissions = user?.permissions ?? [];
  const canReceive = canReceiveCheques(permissions),
    canManage = canManageCheques(permissions);
  const canRead =
    canReceive || canManage || permissions.includes("reports:view");
  const token = canRead ? accessToken : null;
  const subscription = useWorkspaceSubscription(token);
  const access = getWorkspaceAccessState(
    subscription.data,
    subscription.error,
    subscription.isPending,
  );
  const [offset, setOffset] = useState(0),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState("");
  const [receiving, setReceiving] = useState(false);
  const [selected, setSelected] = useState<{
    cheque: ChequeItem;
    action: ChequeAction;
  } | null>(null);
  const [fromDate, setFromDate] = useState(""),
    [toDate, setToDate] = useState(""),
    [view, setView] = useState(""),
    [settledSearch, setSettledSearch] = useState(""),
    [exportMessage, setExportMessage] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () => setSettledSearch(canonicalChequeNumber(search.trim())),
      250,
    );
    return () => clearTimeout(timer);
  }, [search]);
  const exportQuery = useMutation({
    mutationFn: () => {
      if (!token) throw new Error("Session unavailable");
      return exportCheques(token, {
        search: settledSearch,
        status,
        from_date: fromDate,
        to_date: toDate,
        view,
        invoice_id: invoiceID || undefined,
      });
    },
  });
  async function exportRegister() {
    setExportMessage("");
    try {
      const destination = await preparePDFDownload();
      const blob = await exportQuery.mutateAsync();
      setExportMessage(
        await savePDF(
          blob,
          `${colomboBusinessDate()}_Customer-Cheques.csv`,
          destination,
        ),
      );
    } catch (error) {
      setExportMessage(
        error instanceof Error ? error.message : "Export failed.",
      );
    }
  }
  const [actionDate, setActionDate] = useState(colomboBusinessDate),
    [bank, setBank] = useState(""),
    [reason, setReason] = useState(""),
    [error, setError] = useState("");
  const actionRequest = useRef<{ key: string; id: string } | null>(null);
  const { notify } = useToast();
  const query = useCheques(token, tenant?.id, {
    limit: 25,
    offset,
    search: settledSearch,
    status,
    from_date: fromDate || undefined,
    to_date: toDate || undefined,
    view: view || undefined,
    invoice_id: invoiceID || undefined,
  });
  const mutations = useChequeMutations(token);
  const [historyCheque, setHistoryCheque] = useState<ChequeItem | null>(null);
  const canReadJournal = permissions.some((p) =>
    ["journal:write", "journal:approve", "reports:view"].includes(p),
  );
  const busy = mutations.action.isPending || mutations.receive.isPending;
  const openAction = (cheque: ChequeItem, action: ChequeAction) => {
    setSelected({ cheque, action });
    setActionDate(colomboBusinessDate());
    setBank(cheque.bank_account_id ?? "");
    setReason("");
    setError("");
    actionRequest.current = null;
  };
  const submitAction = async () => {
    if (!selected || busy) return;
    const parsed = chequeActionSchema.safeParse({
      date: actionDate,
      bank_account_id: bank || undefined,
      reason,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    if (selected.action === "deposit" && !bank) {
      setError("Choose the receiving bank account");
      return;
    }
    if (
      ["cancel", "dishonour", "represent", "reopen"].includes(
        selected.action,
      ) &&
      !reason.trim()
    ) {
      setError("Enter a reason");
      return;
    }
    const key = JSON.stringify({
      id: selected.cheque.id,
      action: selected.action,
      ...parsed.data,
    });
    if (actionRequest.current?.key !== key)
      actionRequest.current = { key, id: crypto.randomUUID() };
    try {
      const saved = await mutations.action.mutateAsync({
        id: selected.cheque.id,
        action: selected.action,
        payload: { ...parsed.data, request_id: actionRequest.current.id },
      });
      setSelected(null);
      notify({
        id: crypto.randomUUID(),
        title: chequeStatusLabel[saved.status],
        body:
          saved.status === "clearing" || saved.status === "reversal_pending"
            ? "Invoice and bank balances update when the linked journal posts."
            : "Cheque register updated.",
        tone: "success",
        duration: 6000,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update cheque");
    }
  };
  const columns: DataTableColumn<ChequeItem>[] = [
    {
      accessorKey: "cheque_number",
      header: "Cheque",
      cell: ({ row }) => (
        <div>
          <p className="font-mono text-xs font-semibold">
            {formatChequeNumber(row.original.cheque_number)}
          </p>
          <p className="text-xs text-[#61756a]">
            {row.original.bank_name}
            {row.original.bank_code
              ? ` (${row.original.bank_code}${row.original.branch_code ? ` / ${row.original.branch_code}` : ""})`
              : ""}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "customer_name",
      header: "Customer / invoice",
      cell: ({ row }) => (
        <div>
          <p>{row.original.customer_name}</p>
          <Link
            className="text-xs text-emerald-800 underline"
            href={`/invoices?search=${encodeURIComponent(row.original.invoice_number)}`}
          >
            {row.original.invoice_number}
          </Link>
        </div>
      ),
    },
    { accessorKey: "received_date", header: "Received" },
    { accessorKey: "cheque_date", header: "Deposit from" },
    {
      id: "bank_dates",
      header: "Deposit / clearance",
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{row.original.deposited_date || "Not deposited"}</p>
          <p>
            {row.original.bank_account_name || "Receiving account not selected"}
          </p>
          <p className="text-[#61756a]">
            {row.original.deposited_date &&
              row.original.status === "deposited" && (
                <span className="block">
                  {Math.max(
                    0,
                    Math.floor(
                      (Date.parse(colomboBusinessDate()) -
                        Date.parse(row.original.deposited_date)) /
                        86400000,
                    ),
                  )}{" "}
                  days since deposit
                </span>
              )}
            {row.original.cleared_date || "Not cleared"}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "amount",
      header: "Amount",
      align: "right",
      cell: ({ row }) => financialValue(row.original.amount),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <div className="space-y-1">
          <StatusBadge status={chequeStatusLabel[row.original.status]} />
          <p className="max-w-64 text-xs">
            {chequeNextStep(row.original, colomboBusinessDate())}
          </p>
          {row.original.rejection_reason && (
            <p className="max-w-64 text-xs text-red-800">
              {row.original.rejection_reason}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div className="grid min-w-40 grid-cols-1 gap-2 [&>button]:min-h-9 [&>button]:w-full [&>a]:justify-self-start">
          {chequeActions(row.original.status, permissions).map((action) => (
            <Button
              key={action}
              size="sm"
              disabled={
                !access.canWrite ||
                busy ||
                (action === "deposit" &&
                  row.original.cheque_date > colomboBusinessDate())
              }
              onClick={() => openAction(row.original, action)}
            >
              {action === "clear"
                ? "Confirm clearance"
                : action === "represent"
                  ? "Re-present"
                  : action[0].toUpperCase() + action.slice(1)}
            </Button>
          ))}
          {canReadJournal &&
            (row.original.reversal_journal_id ||
              row.original.journal_entry_id) && (
              <Link
                className="self-center text-xs text-emerald-800 underline"
                href={`/journals?search=${encodeURIComponent(row.original.reversal_journal_id ?? row.original.journal_entry_id!)}`}
              >
                Journal
              </Link>
            )}
          <Button
            size="sm"
            onClick={() => {
              setHistoryCheque(row.original);
            }}
          >
            Details / History
          </Button>
        </div>
      ),
    },
  ];
  if (!canRead)
    return <Card>You do not have access to the cheque register.</Card>;
  return (
    <div className="@container/cheques mx-auto min-w-0 max-w-screen-2xl space-y-5 pb-8 [overflow-wrap:anywhere] [&_input]:min-h-11 [&_input]:min-w-0 [&_.bk-select-trigger]:min-h-11 [&_.bk-select-menu]:min-w-full!">
      <PageHeader
        title="Customer cheques"
        subtitle="Track cheques from receipt to clearance. Receivables stay outstanding until the clearance journal posts."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={
                exportQuery.isPending || query.isPending || query.isError
              }
              onClick={() => void exportRegister()}
            >
              {exportQuery.isPending ? "Exporting..." : "Export filtered CSV"}
            </Button>
            {canReceive && (
              <Button
                variant="primary"
                className="min-h-11"
                disabled={!access.canWrite}
                onClick={() => setReceiving(true)}
              >
                Receive cheque
              </Button>
            )}
          </div>
        }
      />
      {exportMessage && (
        <p role="status" className="text-sm">
          {exportMessage}
        </p>
      )}
      {!access.canUseApprovalWorkflow && (
        <Card>
          <p className="text-sm">
            Clearances and dishonours at or above the branch approval
            threshold need the approval workflow, which your plan does not
            include. Smaller amounts post straight away. Receipt and deposit
            remain available.
          </p>
        </Card>
      )}
      <div
        role="group"
        aria-label="Cheque workflow views"
        className="grid auto-rows-fr grid-cols-2 gap-3 @3xl/cheques:grid-cols-3 @7xl/cheques:grid-cols-6"
      >
        {[
          { key: "", label: "All cheques" },
          { key: "ready", label: "Ready to deposit" },
          { key: "post_dated", label: "Post-dated" },
          { key: "awaiting_clearance", label: "Awaiting clearance" },
          { key: "awaiting_posting", label: "Awaiting posting / reversal" },
          { key: "dishonoured", label: "Dishonoured" },
        ].map((item) => {
          const summary = query.data?.summary ?? [];
          const count = item.key
            ? (summary.find((row) => row.view === item.key)?.count ?? 0)
            : summary.reduce((total, row) => total + row.count, 0);
          const amount = item.key
            ? summary.find((row) => row.view === item.key)?.amount
            : undefined;
          return (
            <Button
              key={item.key}
              variant={view === item.key ? "primary" : "secondary"}
              aria-pressed={view === item.key}
              className="h-full! min-h-32 min-w-0 items-stretch justify-start p-4 text-left"
              onClick={() => {
                setView(item.key);
                setStatus("");
                setOffset(0);
              }}
            >
              <span className="flex min-w-0 flex-1 flex-col items-start gap-2">
                <span className="min-h-10 text-xs font-medium leading-5">
                  {item.label}
                </span>
                <span className="text-2xl font-semibold leading-none tabular-nums">
                  {query.isPending
                    ? "..."
                    : query.isError
                      ? "Unavailable"
                      : count}
                </span>
                <span className="mt-auto min-h-5 text-xs leading-5 tabular-nums">
                  {query.isPending
                    ? "Loading amount..."
                    : query.isError
                      ? "Amount unavailable"
                      : item.key
                        ? financialValue(amount ?? "0")
                        : "All filtered records"}
                </span>
              </span>
            </Button>
          );
        })}
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div>
          <p className="text-xs text-[#61756a]">
            Uncleared cheques - selected filters
          </p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {query.isPending
              ? "Loading..."
              : query.isError
                ? "Unavailable"
                : financialValue(query.data.pending_amount)}
          </p>
        </div>
        <p className="max-w-lg text-xs leading-5 text-[#61756a]">
          Included in customer receivables, not available bank cash. Post-dated
          cheques become depositable on their cheque date.
        </p>
        {invoiceID && (
          <Link className="text-sm text-emerald-800 underline" href="/cheques">
            All cheques
          </Link>
        )}
      </Card>
      <Card className="min-w-0 space-y-4 p-4 sm:p-5">
        <div className="grid min-w-0 grid-cols-1 items-end gap-3 @xl/cheques:grid-cols-2 @3xl/cheques:grid-cols-12">
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-[#4a5c53] @xl/cheques:col-span-2 @3xl/cheques:col-span-8 @6xl/cheques:col-span-4">
            Search cheques
            <Input
              type="search"
              aria-label="Search cheques"
              placeholder="Cheque, bank, customer or invoice"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setOffset(0);
              }}
            />
          </label>
          <div className="min-w-0 space-y-1.5 text-xs font-semibold text-[#4a5c53] @3xl/cheques:col-span-4 @6xl/cheques:col-span-2">
            Status
            <CustomSelect
              ariaLabel="Cheque status"
              variant="form"
              className="w-full [&_.bk-select-menu]:w-full!"
              value={status}
              onChange={(value) => {
                setStatus(value);
                setOffset(0);
              }}
              options={[
                { value: "", label: "All statuses" },
                ...Object.entries(chequeStatusLabel).map(([value, label]) => ({
                  value,
                  label,
                })),
              ]}
            />
          </div>
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-[#4a5c53] @3xl/cheques:col-span-5 @6xl/cheques:col-span-2">
            Received from
            <Input
              type="date"
              value={fromDate}
              onChange={(event) => {
                setFromDate(event.target.value);
                setOffset(0);
              }}
            />
          </label>
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-[#4a5c53] @3xl/cheques:col-span-5 @6xl/cheques:col-span-2">
            Received to
            <Input
              type="date"
              value={toDate}
              onChange={(event) => {
                setToDate(event.target.value);
                setOffset(0);
              }}
            />
          </label>
          <Button
            variant="ghost"
            className="min-h-11 w-full self-end @3xl/cheques:col-span-2"
            onClick={() => {
              setFromDate("");
              setToDate("");
              setView("");
              setStatus("");
              setSearch("");
              setOffset(0);
            }}
          >
            Clear filters
          </Button>
        </div>
        {fromDate && toDate && fromDate > toDate && (
          <p role="alert">The start date must be on or before the end date.</p>
        )}
        {query.isError ? (
          <LoadError
            resource="cheques"
            retry={() => void query.refetch()}
            variant="workspace"
          />
        ) : (
          <div className="min-w-0 [&_table]:min-w-[72rem] [&_td]:align-top [&_td]:py-4 [&_td:nth-child(1)]:max-w-40 [&_td:nth-child(2)]:max-w-44 [&_td:nth-child(3)]:whitespace-nowrap [&_td:nth-child(4)]:whitespace-nowrap [&_td:nth-child(5)]:max-w-44 [&_td:nth-child(6)]:whitespace-nowrap [&_td:nth-child(7)]:w-56 [&_td:nth-child(8)]:min-w-44">
            <DataTable
              columns={columns}
              data={query.data?.cheques ?? []}
              loading={query.isPending}
              emptyTitle="No cheques found"
              emptyDescription="Receive a cheque against an issued invoice to start tracking it."
              serverPagination={{
                total: query.data?.pagination.total ?? 0,
                limit: 25,
                offset,
                onPageChange: setOffset,
              }}
            />
          </div>
        )}
      </Card>
      {receiving && canReceive && (
        <ReceiveChequeDialog
          key={`${tenant?.id}:${invoiceID}`}
          invoiceID={invoiceID}
          token={token}
          pending={mutations.receive.isPending}
          canWrite={access.canWrite}
          onClose={() => setReceiving(false)}
          onSubmit={async (payload) => {
            await mutations.receive.mutateAsync(payload);
            setReceiving(false);
            notify({
              id: crypto.randomUUID(),
              title: "Cheque received",
              body: "Receivables remain outstanding until clearance. The amount is reserved against duplicate collection.",
              tone: "success",
              duration: 6000,
            });
          }}
        />
      )}
      {historyCheque && (
        <ChequeDetailDialog
          id={historyCheque.id}
          token={token}
          tenant={tenant?.id}
          permissions={permissions}
          canWrite={access.canWrite}
          onClose={() => setHistoryCheque(null)}
          onAction={(cheque, action) => {
            setHistoryCheque(null);
            openAction(cheque, action);
          }}
        />
      )}
      {selected && (
        <BranchDialog
          open
          onClose={() => {
            if (!busy) setSelected(null);
          }}
          title={`${selected.action === "clear" ? "Confirm clearance" : selected.action === "represent" ? "Re-present" : selected.action[0].toUpperCase() + selected.action.slice(1)} cheque ${formatChequeNumber(selected.cheque.cheque_number)}`}
          subtitle={`${selected.cheque.invoice_number} - ${financialValue(selected.cheque.amount)}`}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submitAction();
            }}
          >
            <p className="text-xs leading-5 text-[#61756a]">
              {selected.action === "clear"
                ? "Confirm only after funds clear at the bank. The clearance posts to the ledger straight away; only amounts at or above the branch approval threshold go to the approval queue."
                : selected.action === "dishonour" &&
                    selected.cheque.status === "cleared"
                  ? "A linked reversal will restore receivables when posted. The original journal remains unchanged."
                  : "This action records the cheque's operational status without creating income."}
            </p>
            <label className="grid min-w-0 gap-1.5 text-sm">
              Event date
              <Input
                type="date"
                required
                max={colomboBusinessDate()}
                value={actionDate}
                onChange={(e) => setActionDate(e.target.value)}
              />
            </label>
            {selected.action === "deposit" && (
              <div className="space-y-2">
                <label className="text-sm">Receiving bank account</label>
                <ChequeRecordSelector
                  kind="bank"
                  token={token}
                  value={bank}
                  onChange={setBank}
                  selectedLabel={selected.cheque.bank_account_name}
                />
                <Link href="/accounts" className="text-xs underline">
                  Review bank account setup
                </Link>
              </div>
            )}
            {["cancel", "dishonour", "represent", "reopen"].includes(
              selected.action,
            ) && (
              <label className="grid min-w-0 gap-1.5 text-sm">
                Reason
                <Input
                  required
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            <Button
              type="submit"
              variant="primary"
              disabled={busy || !access.canWrite}
            >
              {busy ? "Saving..." : "Confirm"}
            </Button>
          </form>
        </BranchDialog>
      )}
    </div>
  );
}
function ReceiveChequeDialog({
  invoiceID,
  token,
  pending,
  canWrite,
  onClose,
  onSubmit,
}: {
  invoiceID: string;
  token: string | null;
  pending: boolean;
  canWrite: boolean;
  onClose: () => void;
  onSubmit: (payload: ReceiveChequePayload) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [available, setAvailable] = useState<string>();
  const identity = useRef<{ key: string; id: string } | null>(null);
  const submitting = useRef(false);
  const {
    register,
    control,
    watch,
    setValue,
    handleSubmit,
    setError: setFieldError,
    formState: { errors },
  } = useForm<Omit<ReceiveChequePayload, "request_id">>({
    defaultValues: {
      invoice_id: invoiceID,
      cheque_number: "",
      bank_name: "",
      bank_code: "",
      branch_code: "",
      amount: "",
      received_date: colomboBusinessDate(),
      cheque_date: colomboBusinessDate(),
      notes: "",
    },
  });
  const submit = handleSubmit(async (values) => {
    if (submitting.current || !canWrite) return;
    const parsed = receiveChequeSchema.safeParse(values);
    if (!parsed.success) {
      setError("Check the highlighted fields before receiving this cheque.");
      for (const issue of parsed.error.issues)
        setFieldError(
          issue.path[0] as keyof Omit<ReceiveChequePayload, "request_id">,
          { message: issue.message },
        );
      return;
    }
    const difference =
      available === undefined
        ? null
        : cashOpeningDifference(parsed.data.amount, available);
    if (
      difference === null ||
      (!difference.startsWith("-") && difference !== "0.00")
    ) {
      setFieldError("amount", {
        message: "Amount must not exceed the invoice's available balance.",
      });
      setError("Choose an available invoice and check the cheque amount.");
      return;
    }
    setError("");
    const key = JSON.stringify(parsed.data);
    if (identity.current?.key !== key)
      identity.current = { key, id: crypto.randomUUID() };
    submitting.current = true;
    try {
      await onSubmit({ ...parsed.data, request_id: identity.current.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not receive cheque");
    } finally {
      submitting.current = false;
    }
  });
  return (
    <BranchDialog
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      title="Receive customer cheque"
      subtitle="Record the instrument now. Funds remain uncleared until clearance is posted."
      maxWidthClassName="md:max-w-3xl"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[#61756a]">
            No bank or sales posting occurs at receipt.
          </p>
          <div className="flex gap-3">
            <Button type="button" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="receive-customer-cheque"
              variant="primary"
              disabled={
                pending ||
                !canWrite ||
                !watch("invoice_id") ||
                available === undefined
              }
            >
              {pending ? "Saving..." : "Receive cheque"}
            </Button>
          </div>
        </div>
      }
    >
      <form
        id="receive-customer-cheque"
        noValidate
        onSubmit={submit}
        className="space-y-5"
      >
        <input type="hidden" {...register("invoice_id")} />
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            {error}
          </p>
        )}
        <section className="space-y-3 rounded-xl border border-[#e4ebe7] bg-[#f8fbf9] p-4">
          <h3 className="text-sm font-semibold">1. Choose the invoice</h3>
          <ChequeRecordSelector
            kind="invoice"
            token={token}
            value={watch("invoice_id")}
            onChange={(value) => {
              setAvailable(undefined);
              setValue("invoice_id", value, { shouldValidate: true });
            }}
            invoiceID={invoiceID}
            onAvailabilityChange={setAvailable}
          />
          {errors.invoice_id && (
            <p className="text-sm text-red-700">{errors.invoice_id.message}</p>
          )}
          {available !== undefined && (
            <p role="status" className="text-sm font-semibold text-[#056b4b]">
              Available to collect: {financialValue(available)}
            </p>
          )}
        </section>
        <section className="space-y-4">
          <div>
            <h3 className="text-sm font-semibold">2. Cheque details</h3>
            <p className="mt-1 text-xs leading-5 text-[#61756a]">
              Copy the serial and routing codes from the cheque. Keep leading
              zeros; bank and branch codes are separate from the serial.
            </p>
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <label className="grid min-w-0 content-start gap-1.5 text-sm">
              Cheque serial number
              <Controller
                name="cheque_number"
                control={control}
                render={({ field }) => (
                  <ChequeNumberInput
                    name={field.name}
                    value={field.value}
                    onValueChange={field.onChange}
                    onBlur={field.onBlur}
                    placeholder="0001 2345"
                    aria-invalid={Boolean(errors.cheque_number)}
                  />
                )}
              />
              {errors.cheque_number && (
                <span className="text-xs text-red-700">
                  {errors.cheque_number.message}
                </span>
              )}
            </label>
            <label className="grid min-w-0 content-start gap-1.5 text-sm">
              Issuing bank name
              <Input
                placeholder="Bank printed on the cheque"
                maxLength={100}
                aria-invalid={Boolean(errors.bank_name)}
                {...register("bank_name")}
              />
              {errors.bank_name && (
                <span className="text-xs text-red-700">
                  {errors.bank_name.message}
                </span>
              )}
            </label>
            <label className="grid min-w-0 content-start gap-1.5 text-sm">
              Bank code (optional)
              <Input
                inputMode="numeric"
                placeholder="4 digits"
                maxLength={4}
                aria-invalid={Boolean(errors.bank_code)}
                {...register("bank_code")}
              />
              {errors.bank_code && (
                <span className="text-xs text-red-700">
                  {errors.bank_code.message}
                </span>
              )}
            </label>
            <label className="grid min-w-0 content-start gap-1.5 text-sm">
              Branch code (optional)
              <Input
                inputMode="numeric"
                placeholder="3 digits"
                maxLength={3}
                aria-invalid={Boolean(errors.branch_code)}
                {...register("branch_code")}
              />
              {errors.branch_code && (
                <span className="text-xs text-red-700">
                  {errors.branch_code.message}
                </span>
              )}
            </label>
            <label className="grid min-w-0 content-start gap-1.5 text-sm">
              Amount (LKR)
              <Input
                inputMode="decimal"
                placeholder="0.00"
                aria-invalid={Boolean(errors.amount)}
                {...register("amount")}
              />
              {errors.amount && (
                <span className="text-xs text-red-700">
                  {errors.amount.message}
                </span>
              )}
            </label>
            <label className="grid min-w-0 content-start gap-1.5 text-sm">
              Received date
              <Input
                type="date"
                max={colomboBusinessDate()}
                aria-invalid={Boolean(errors.received_date)}
                {...register("received_date")}
              />
              {errors.received_date && (
                <span className="text-xs text-red-700">
                  {errors.received_date.message}
                </span>
              )}
            </label>
            <label className="grid min-w-0 content-start gap-1.5 text-sm">
              Cheque date / deposit from
              <Input
                type="date"
                aria-invalid={Boolean(errors.cheque_date)}
                {...register("cheque_date")}
              />
              {errors.cheque_date && (
                <span className="text-xs text-red-700">
                  {errors.cheque_date.message}
                </span>
              )}
              <span className="text-xs text-[#61756a]">
                Post-dated cheques become depositable on this date.
              </span>
            </label>
            <label className="grid min-w-0 content-start gap-1.5 text-sm">
              Notes (optional)
              <Input maxLength={500} {...register("notes")} />
              {errors.notes && (
                <span className="text-xs text-red-700">
                  {errors.notes.message}
                </span>
              )}
            </label>
          </div>
        </section>
      </form>
    </BranchDialog>
  );
}
