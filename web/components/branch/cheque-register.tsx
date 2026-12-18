"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCheques,
  useChequeMutations,
  useChequeEvents,
} from "@/hooks/use-cheque-queries";
import {
  useWorkspaceAccounts,
  useWorkspaceInvoices,
  useWorkspaceSubscription,
} from "@/hooks/use-workspace-queries";
import { getWorkspaceAccessState } from "@/lib/subscription-access";
import { colomboBusinessDate } from "@/lib/cash-opening";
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
import { isBankAsset } from "@/features/workspace/payment-routing";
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
  const [receiving, setReceiving] = useState(Boolean(invoiceID));
  const [selected, setSelected] = useState<{
    cheque: ChequeItem;
    action: ChequeAction;
  } | null>(null);
  const [actionDate, setActionDate] = useState(colomboBusinessDate),
    [bank, setBank] = useState(""),
    [reason, setReason] = useState(""),
    [error, setError] = useState("");
  const actionRequest = useRef<{ key: string; id: string } | null>(null);
  const { notify } = useToast();
  const query = useCheques(token, tenant?.id, {
    limit: 25,
    offset,
    search,
    status,
    invoice_id: invoiceID || undefined,
  });
  const mutations = useChequeMutations(token);
  const accounts = useWorkspaceAccounts(canManage ? token : null, {
    limit: 200,
    status: "active",
  });
  const [historyCheque, setHistoryCheque] = useState<ChequeItem | null>(null),
    [historyOffset, setHistoryOffset] = useState(0);
  const history = useChequeEvents(
    token,
    tenant?.id,
    historyCheque?.id,
    historyOffset,
  );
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
      ["cancel", "dishonour", "represent"].includes(selected.action) &&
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
            {row.original.cheque_number}
          </p>
          <p className="text-xs text-[#61756a]">{row.original.bank_name}</p>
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
          <p className="text-[#61756a]">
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
        <StatusBadge status={chequeStatusLabel[row.original.status]} />
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-2">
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
              setHistoryOffset(0);
            }}
          >
            History
          </Button>
        </div>
      ),
    },
  ];
  if (!canRead)
    return <Card>You do not have access to the cheque register.</Card>;
  return (
    <div className="mx-auto max-w-screen-2xl space-y-5 pb-8">
      <PageHeader
        title="Customer cheques"
        subtitle="Track cheques from receipt to clearance. Receivables stay outstanding until the clearance journal posts."
        actions={
          canReceive ? (
            <Button
              variant="primary"
              disabled={!access.canWrite}
              onClick={() => setReceiving(true)}
            >
              Receive cheque
            </Button>
          ) : undefined
        }
      />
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
      <Card className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <Input
            aria-label="Search cheques"
            placeholder="Cheque number, bank, customer or invoice"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOffset(0);
            }}
          />
          <CustomSelect
            ariaLabel="Cheque status"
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
        {query.isError ? (
          <LoadError
            resource="cheques"
            retry={() => void query.refetch()}
            variant="workspace"
          />
        ) : (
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
        )}
      </Card>
      {receiving && canReceive && (
        <ReceiveChequeDialog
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
        <BranchDialog
          open
          onClose={() => setHistoryCheque(null)}
          title={`Cheque ${historyCheque.cheque_number} history`}
          subtitle="Recorded events and linked journals"
        >
          <div className="space-y-3">
            <p className="text-xs text-[#61756a]">
              {historyCheque.notes || "No receipt notes"}
            </p>
            {history.isError ? (
              <LoadError
                resource="cheque history"
                retry={() => void history.refetch()}
              />
            ) : (
              <DataTable
                data={history.data?.events ?? []}
                loading={history.isPending}
                columns={[
                  {
                    accessorKey: "action",
                    header: "Event",
                    cell: ({ row }) => row.original.action.replaceAll("_", " "),
                  },
                  { accessorKey: "date", header: "Date" },
                  { accessorKey: "reason", header: "Reason" },
                  {
                    id: "journal",
                    header: "Journal",
                    cell: ({ row }) =>
                      canReadJournal && row.original.journal_entry_id ? (
                        <Link
                          href={`/journals?search=${encodeURIComponent(row.original.journal_entry_id)}`}
                          className="text-emerald-800 underline"
                        >
                          Open
                        </Link>
                      ) : (
                        "-"
                      ),
                  },
                ]}
                serverPagination={{
                  total: history.data?.pagination.total ?? 0,
                  limit: 10,
                  offset: historyOffset,
                  onPageChange: setHistoryOffset,
                }}
              />
            )}
          </div>
        </BranchDialog>
      )}
      {selected && (
        <BranchDialog
          open
          onClose={() => {
            if (!busy) setSelected(null);
          }}
          title={`${selected.action === "clear" ? "Confirm clearance" : selected.action === "represent" ? "Re-present" : selected.action[0].toUpperCase() + selected.action.slice(1)} cheque ${selected.cheque.cheque_number}`}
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
                ? "Confirm only after funds clear at the bank. A linked journal follows the approval and posting workflow."
                : selected.action === "dishonour" &&
                    selected.cheque.status === "cleared"
                  ? "A linked reversal will restore receivables when posted. The original journal remains unchanged."
                  : "This action records the cheque's operational status without creating income."}
            </p>
            <label className="block space-y-1 text-sm">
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
              <div className="space-y-1 text-sm">
                <span>Receiving bank account</span>
                {accounts.isError ? (
                  <LoadError
                    resource="bank accounts"
                    retry={() => void accounts.refetch()}
                  />
                ) : (
                  <CustomSelect
                    ariaLabel="Receiving bank account"
                    variant="form"
                    value={bank}
                    onChange={setBank}
                    placeholder={
                      accounts.isPending
                        ? "Loading accounts..."
                        : "Choose a bank account"
                    }
                    options={(accounts.data?.accounts ?? [])
                      .filter(isBankAsset)
                      .map((a) => ({
                        value: a.id,
                        label: `${a.code} - ${a.name}`,
                      }))}
                  />
                )}
                <Link
                  href="/accounts"
                  className="text-xs text-emerald-800 underline"
                >
                  Review bank account setup
                </Link>
              </div>
            )}
            {["cancel", "dishonour", "represent"].includes(selected.action) && (
              <label className="block space-y-1 text-sm">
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
  const [error, setError] = useState(""),
    [search, setSearch] = useState("");
  const identity = useRef<{ key: string; id: string } | null>(null);
  const submitting = useRef(false);
  const invoices = useWorkspaceInvoices(token, {
    limit: 50,
    search: search || undefined,
    invoice_id: invoiceID || undefined,
  });
  const { register, watch, setValue, handleSubmit } = useForm<
    Omit<ReceiveChequePayload, "request_id">
  >({
    defaultValues: {
      invoice_id: invoiceID,
      cheque_number: "",
      bank_name: "",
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
      setError(parsed.error.issues[0].message);
      return;
    }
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
      subtitle="No bank or sales posting occurs at receipt."
    >
      <form onSubmit={submit} className="space-y-4">
        {!invoiceID && (
          <Input
            aria-label="Find invoice"
            placeholder="Search issued invoice or customer"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        {invoices.isError ? (
          <LoadError
            resource="invoices"
            retry={() => void invoices.refetch()}
          />
        ) : (
          <CustomSelect
            ariaLabel="Invoice"
            variant="form"
            value={watch("invoice_id")}
            onChange={(value) => setValue("invoice_id", value)}
            placeholder={
              invoices.isPending
                ? "Loading invoices..."
                : "Choose an issued invoice"
            }
            options={(invoices.data?.invoices ?? [])
              .filter((i) => ["sent", "partial", "overdue"].includes(i.status))
              .map((i) => ({
                value: i.id,
                label: `${i.invoice_number} - ${i.customer_name} - ${financialValue(i.available_to_collect ?? i.outstanding)} available`,
              }))}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            Cheque number
            <Input required {...register("cheque_number")} />
          </label>
          <label className="space-y-1 text-sm">
            Cheque bank name
            <Input required {...register("bank_name")} />
          </label>
          <label className="space-y-1 text-sm">
            Amount (LKR)
            <Input required inputMode="decimal" {...register("amount")} />
          </label>
          <label className="space-y-1 text-sm">
            Received date
            <Input
              required
              type="date"
              max={colomboBusinessDate()}
              {...register("received_date")}
            />
          </label>
          <label className="space-y-1 text-sm">
            Cheque date / deposit from
            <Input required type="date" {...register("cheque_date")} />
          </label>
          <label className="space-y-1 text-sm">
            Notes (optional)
            <Input {...register("notes")} />
          </label>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          disabled={pending || !canWrite || invoices.isError}
        >
          {pending ? "Saving..." : "Receive cheque"}
        </Button>
      </form>
    </BranchDialog>
  );
}
