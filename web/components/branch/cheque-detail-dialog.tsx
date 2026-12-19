"use client";
import Link from "next/link";
import { ChequeNumberInput } from "./cheque-number-input";
import { formatChequeNumber } from "@/lib/cheque-number";
import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { BranchDialog } from "./branch-dialog";
import {
  Button,
  Input,
  LoadError,
  StatusBadge,
} from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { DataTable } from "@/components/ui/data-table";
import {
  useChequeDetail,
  useChequeEvents,
  useChequeEvidence,
  useUploadChequeEvidence,
  useCorrectCheque,
} from "@/hooks/use-cheque-queries";
import {
  getChequePDF,
  downloadChequeEvidence,
  type ChequeItem,
  type ChequeAction,
  type ChequeEvidence,
} from "@/lib/api/cheques";
import {
  chequeNextStep,
  chequeStatusLabel,
  chequeActions,
  canManageCheques,
  canReceiveCheques,
} from "@/features/workspace/cheque-actions";
import { financialValue } from "@/features/workspace/branch-books";
import { correctChequeSchema } from "@/lib/validation/schemas";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { pdfFilename, preparePDFDownload, savePDF } from "@/lib/pdf-downloads";

export function ChequeDetailDialog({
  id,
  token,
  tenant,
  permissions,
  canWrite,
  onClose,
  onAction,
}: {
  id: string;
  token: string | null;
  tenant?: string;
  permissions: string[];
  canWrite: boolean;
  onClose: () => void;
  onAction: (cheque: ChequeItem, action: ChequeAction) => void;
}) {
  const detail = useChequeDetail(token, tenant, id),
    [offset, setOffset] = useState(0),
    [correcting, setCorrecting] = useState(false),
    [message, setMessage] = useState("");
  const history = useChequeEvents(token, tenant, id, offset),
    evidence = useChequeEvidence(token, tenant, id),
    upload = useUploadChequeEvidence(token);
  const [evidenceKind, setEvidenceKind] = useState("cheque");
  const [fileKey, setFileKey] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const download = useMutation({
    mutationFn: ({
      kind,
      evidenceID,
    }: {
      kind?: "receipt" | "deposit";
      evidenceID?: string;
    }) => {
      if (!token) throw new Error("Session unavailable");
      return evidenceID
        ? downloadChequeEvidence(token, id, evidenceID)
        : getChequePDF(token, id, kind ?? "receipt");
    },
  });
  const ch = detail.data;
  async function documentAction(kind: "receipt" | "deposit", open = false) {
    setMessage("");
    let popup: Window | null = null;
    try {
      if (open) {
        popup = window.open("", "_blank");
        if (!popup)
          throw new Error(
            "Allow a new tab to open this PDF, or download it instead.",
          );
        popup.opener = null;
      }
      const destination = open ? undefined : await preparePDFDownload();
      const blob = await download.mutateAsync({ kind });
      if (blob.type !== "application/pdf") throw new Error("PDF unavailable");
      if (popup) {
        const url = URL.createObjectURL(blob);
        popup.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else if (ch)
        setMessage(
          await savePDF(
            blob,
            pdfFilename(
              kind === "receipt" ? "cheque-receipt" : "cheque-deposit",
              ch.cheque_number,
              id,
              {
                date: kind === "receipt" ? ch.received_date : ch.deposited_date,
              },
            ),
            destination,
          ),
        );
    } catch (error) {
      popup?.close();
      setMessage(
        error instanceof DOMException && error.name === "AbortError"
          ? "Download cancelled."
          : error instanceof Error
            ? error.message
            : "Could not open document.",
      );
    }
  }
  async function evidenceDownload(item: ChequeEvidence) {
    setMessage("");
    try {
      const destination = await preparePDFDownload();
      const blob = await download.mutateAsync({ evidenceID: item.id });
      setMessage(await savePDF(blob, item.name, destination));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not download evidence.",
      );
    }
  }
  if (correcting && ch)
    return (
      <CorrectChequeDialog
        cheque={ch}
        token={token}
        onClose={() => setCorrecting(false)}
      />
    );
  return (
    <BranchDialog
      open
      onClose={onClose}
      title={
        ch ? `Cheque ${formatChequeNumber(ch.cheque_number)}` : "Cheque details"
      }
      subtitle="Instrument, collection progress, supporting documents and immutable history"
      maxWidthClassName="md:max-w-4xl"
    >
      {detail.isError ? (
        <LoadError
          resource="cheque details"
          retry={() => void detail.refetch()}
        />
      ) : !ch ? (
        <p role="status">Loading cheque...</p>
      ) : (
        <div className="min-w-0 space-y-6 [&_input]:min-h-11 [&_.bk-select-trigger]:min-h-11">
          <div className="rounded-xl border border-[#e4ebe7] bg-[#fbfcfb] p-4 sm:p-5">
            <div className="flex flex-col gap-4 border-b border-[#e4ebe7] pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#61756a]">
                  Customer / invoice
                </p>
                <p className="mt-1 font-semibold">{ch.customer_name}</p>
                <p className="mt-1 text-sm text-[#61756a]">
                  {ch.invoice_number}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3 sm:flex-col sm:items-end">
                <p className="text-xl font-semibold tabular-nums">
                  {financialValue(ch.amount)}
                </p>
                <StatusBadge status={chequeStatusLabel[ch.status]} />
              </div>
            </div>
            <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-4 pt-4 sm:grid-cols-2">
              {[
                { label: "Issuing bank", value: ch.bank_name },
                {
                  label: "Bank / branch code",
                  value: `${ch.bank_code || "Not recorded"} / ${ch.branch_code || "Not recorded"}`,
                },
                {
                  label: "Receiving account",
                  value: ch.bank_account_name || "Not selected",
                },
                { label: "Received date", value: ch.received_date },
                { label: "Cheque date", value: ch.cheque_date },
                {
                  label: "Deposited date",
                  value: ch.deposited_date || "Not deposited",
                },
                {
                  label: "Cleared date",
                  value: ch.cleared_date || "Not cleared",
                },
              ].map((item) => (
                <div key={item.label} className="min-w-0 space-y-1">
                  <dt className="text-xs font-medium text-[#61756a]">
                    {item.label}
                  </dt>
                  <dd className="break-words text-sm font-medium leading-5">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <div
            role="status"
            className="space-y-2 rounded-xl bg-emerald-50 p-4 text-sm"
          >
            <p className="font-semibold">
              {chequeNextStep(ch, colomboBusinessDate())}
            </p>
            {ch.journal_state && (
              <p>
                Journal: {ch.journal_state.replaceAll("_", " ")} / Approval:{" "}
                {ch.approval_state.replaceAll("_", " ") || "Not required"}
              </p>
            )}
            {ch.rejection_reason && (
              <p className="text-red-800">
                Rejection reason: {ch.rejection_reason}
              </p>
            )}
            {ch.notes && <p>Notes: {ch.notes}</p>}
            {(ch.journal_entry_id || ch.reversal_journal_id) &&
              permissions.some((p) =>
                ["reports:view", "journal:write", "journal:approve"].includes(
                  p,
                ),
              ) && (
                <Link
                  className="underline"
                  href={`/journals?search=${encodeURIComponent(ch.reversal_journal_id ?? ch.journal_entry_id!)}`}
                >
                  Review linked journal
                </Link>
              )}
          </div>
          <div className="flex flex-wrap items-center gap-2 [&>button]:min-h-10">
            {chequeActions(ch.status, permissions).map((action) => (
              <Button
                key={action}
                size="sm"
                disabled={!canWrite}
                onClick={() => onAction(ch, action)}
              >
                {action === "clear"
                  ? "Confirm clearance"
                  : action === "represent"
                    ? "Re-present"
                    : action[0].toUpperCase() + action.slice(1)}
              </Button>
            ))}
            {ch.status === "received" && canManageCheques(permissions) && (
              <Button
                size="sm"
                disabled={!canWrite}
                onClick={() => setCorrecting(true)}
              >
                Correct details
              </Button>
            )}
          </div>
          <section className="space-y-2">
            <h3 className="font-semibold">Documents</h3>
            <p className="text-xs">
              Acknowledgments do not confirm cleared funds. Deposit records are
              app records, not bank-issued slips.
            </p>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-[#e4ebe7] p-4">
                <h4 className="text-sm font-semibold">
                  Received acknowledgment
                </h4>
                <div className="mt-auto grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    className="min-h-10"
                    disabled={download.isPending}
                    onClick={() => void documentAction("receipt")}
                  >
                    Download PDF
                  </Button>
                  <Button
                    size="sm"
                    className="min-h-10"
                    disabled={download.isPending}
                    onClick={() => void documentAction("receipt", true)}
                  >
                    Open / Print
                  </Button>
                </div>
              </div>
              {ch.deposited_date && (
                <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-[#e4ebe7] p-4">
                  <h4 className="text-sm font-semibold">Deposit record</h4>
                  <div className="mt-auto grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      className="min-h-10"
                      disabled={download.isPending}
                      onClick={() => void documentAction("deposit")}
                    >
                      Download PDF
                    </Button>
                    <Button
                      size="sm"
                      className="min-h-10"
                      disabled={download.isPending}
                      onClick={() => void documentAction("deposit", true)}
                    >
                      Open / Print
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </section>
          <section className="space-y-3">
            <h3 className="font-semibold">Supporting evidence</h3>
            <p className="text-xs">
              PDF, PNG or JPEG; up to 5 MiB each and 10 files per cheque.
              Images: at most 4096 pixels per side and 4 million pixels. Files
              remain in the audit record.
            </p>
            {evidence.isError ? (
              <LoadError
                resource="evidence"
                retry={() => void evidence.refetch()}
              />
            ) : evidence.isPending ? (
              <p role="status">Loading evidence...</p>
            ) : (
              <ul className="space-y-2">
                {(evidence.data?.evidence.length ?? 0) === 0 && (
                  <li className="rounded-lg border border-dashed border-[#dce5e0] p-4 text-sm text-[#61756a]">
                    No supporting documents attached yet.
                  </li>
                )}
                {(evidence.data?.evidence ?? []).map((item) => (
                  <li
                    key={item.id}
                    className="grid min-w-0 gap-3 rounded-lg border border-[#e4ebe7] p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                  >
                    <span className="min-w-0 break-words leading-5">
                      {item.name} ({item.kind})<br />
                      <span className="text-xs">
                        {item.actor_email || "Recorded user"} /{" "}
                        {item.created_at}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      disabled={download.isPending}
                      onClick={() => void evidenceDownload(item)}
                    >
                      Download
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {canWrite &&
              (canReceiveCheques(permissions) ||
                canManageCheques(permissions)) && (
                <div className="grid min-w-0 items-end gap-3 rounded-xl border border-[#e4ebe7] bg-[#fbfcfb] p-4 sm:grid-cols-2 [&_.bk-select-menu]:w-full!">
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-xs font-semibold text-[#61756a]">
                      Evidence type
                    </p>
                    <CustomSelect
                      ariaLabel="Evidence type"
                      variant="form"
                      value={evidenceKind}
                      onChange={setEvidenceKind}
                      options={[
                        { value: "cheque", label: "Cheque image / copy" },
                        { value: "deposit", label: "Bank deposit slip" },
                        {
                          value: "return",
                          label: "Bank return / dishonour notice",
                        },
                        { value: "other", label: "Other supporting document" },
                      ]}
                    />
                  </div>
                  <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-[#61756a]">
                    Supporting file
                    <Input
                      key={fileKey}
                      className="h-auto min-h-11 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-emerald-50 file:px-2 file:py-1 file:text-xs"
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg"
                      aria-label="Supporting file"
                      onChange={(event) =>
                        setSelectedFile(event.target.files?.[0] ?? null)
                      }
                    />
                  </label>
                  <Button
                    size="sm"
                    className="min-h-11 w-full sm:col-span-2 sm:w-auto sm:justify-self-end"
                    disabled={
                      !selectedFile ||
                      upload.isPending ||
                      (evidence.data?.evidence.length ?? 0) >= 10
                    }
                    onClick={async () => {
                      if (!selectedFile) return;
                      try {
                        await upload.mutateAsync({
                          id,
                          file: selectedFile,
                          kind: evidenceKind,
                        });
                        setFileKey((value) => value + 1);
                        setSelectedFile(null);
                        setMessage("Evidence added to the audit record.");
                      } catch (error) {
                        setMessage(
                          error instanceof Error
                            ? error.message
                            : "Upload failed.",
                        );
                      }
                    }}
                  >
                    {upload.isPending ? "Uploading..." : "Upload evidence"}
                  </Button>
                </div>
              )}
          </section>
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
          <section className="min-w-0 space-y-3 [&_table]:min-w-[48rem] [&_td]:max-w-56 [&_td]:align-top [&_td]:py-3 [&_td]:break-words [&_td:nth-child(2)]:whitespace-nowrap">
            <h3 className="font-semibold">History</h3>
            {history.isError ? (
              <LoadError
                resource="history"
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
                  { accessorKey: "date", header: "Effective date" },
                  {
                    accessorKey: "actor_email",
                    header: "Performed by",
                    cell: ({ row }) =>
                      row.original.actor_email || row.original.actor_id,
                  },
                  { accessorKey: "recorded_at", header: "Recorded at" },
                  {
                    accessorKey: "reason",
                    header: "Reason / evidence",
                    cell: ({ row }) => (
                      <div>
                        {row.original.reason}
                        {row.original.before && row.original.after && (
                          <details>
                            <summary className="cursor-pointer underline">
                              View correction
                            </summary>
                            {(
                              [
                                "cheque_number",
                                "bank_name",
                                "bank_code",
                                "branch_code",
                                "received_date",
                                "cheque_date",
                                "notes",
                              ] as const
                            ).map((field) => (
                              <p key={field}>
                                {field.replaceAll("_", " ")}:{" "}
                                {row.original.before?.[field] || "(blank)"} to{" "}
                                {row.original.after?.[field] || "(blank)"}
                              </p>
                            ))}
                          </details>
                        )}
                      </div>
                    ),
                  },
                  {
                    id: "journal",
                    header: "Journal",
                    cell: ({ row }) =>
                      row.original.journal_entry_id &&
                      permissions.some((p) =>
                        [
                          "reports:view",
                          "journal:write",
                          "journal:approve",
                        ].includes(p),
                      ) ? (
                        <Link
                          className="underline"
                          href={`/journals?search=${encodeURIComponent(row.original.journal_entry_id)}`}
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
                  offset,
                  onPageChange: setOffset,
                }}
              />
            )}
          </section>
        </div>
      )}
    </BranchDialog>
  );
}
function CorrectChequeDialog({
  cheque,
  token,
  onClose,
}: {
  cheque: ChequeItem;
  token: string | null;
  onClose: () => void;
}) {
  const correction = useCorrectCheque(token),
    [error, setError] = useState("");
  const identity = useRef<{ key: string; id: string } | null>(null);
  const { register, control, handleSubmit } = useForm({
    defaultValues: {
      cheque_number: cheque.cheque_number,
      bank_name: cheque.bank_name,
      bank_code: cheque.bank_code ?? "",
      branch_code: cheque.branch_code ?? "",
      received_date: cheque.received_date,
      cheque_date: cheque.cheque_date,
      notes: cheque.notes,
      reason: "",
    },
  });
  return (
    <BranchDialog
      open
      onClose={() => {
        if (!correction.isPending) onClose();
      }}
      title={`Correct undeposited cheque ${formatChequeNumber(cheque.cheque_number)}`}
      subtitle="Amount, invoice and customer stay fixed. The old values and correction reason remain in immutable history."
    >
      <form
        className="grid min-w-0 gap-4 sm:grid-cols-2"
        onSubmit={handleSubmit(async (values) => {
          const parsed = correctChequeSchema.safeParse(values);
          if (!parsed.success) {
            setError(parsed.error.issues[0].message);
            return;
          }
          const key = JSON.stringify(parsed.data);
          if (identity.current?.key !== key)
            identity.current = { key, id: crypto.randomUUID() };
          try {
            await correction.mutateAsync({
              id: cheque.id,
              payload: { ...parsed.data, request_id: identity.current.id },
            });
            onClose();
          } catch (error) {
            setError(
              error instanceof Error ? error.message : "Correction failed.",
            );
          }
        })}
      >
        <label className="grid min-w-0 content-start gap-1.5 text-sm">
          Cheque number
          <Controller
            name="cheque_number"
            control={control}
            render={({ field }) => (
              <ChequeNumberInput
                required
                name={field.name}
                value={field.value}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
              />
            )}
          />
        </label>
        <label className="grid min-w-0 content-start gap-1.5 text-sm">
          Issuing bank
          <Input required {...register("bank_name")} />
        </label>
        <label className="grid min-w-0 content-start gap-1.5 text-sm">
          Bank code (optional)
          <Input
            inputMode="numeric"
            maxLength={4}
            placeholder="4 digits"
            {...register("bank_code")}
          />
        </label>
        <label className="grid min-w-0 content-start gap-1.5 text-sm">
          Branch code (optional)
          <Input
            inputMode="numeric"
            maxLength={3}
            placeholder="3 digits"
            {...register("branch_code")}
          />
        </label>
        <label className="grid min-w-0 content-start gap-1.5 text-sm">
          Received date
          <Input required type="date" {...register("received_date")} />
        </label>
        <label className="grid min-w-0 content-start gap-1.5 text-sm">
          Cheque date
          <Input required type="date" {...register("cheque_date")} />
        </label>
        <label className="grid min-w-0 content-start gap-1.5 text-sm sm:col-span-2">
          Notes
          <Input {...register("notes")} />
        </label>
        <label className="grid min-w-0 content-start gap-1.5 text-sm sm:col-span-2">
          Correction reason
          <Input required {...register("reason")} />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700 sm:col-span-2">
            {error}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          className="min-h-11 w-full sm:col-span-2 sm:w-auto sm:justify-self-end"
          disabled={correction.isPending}
        >
          {correction.isPending ? "Saving..." : "Save audited correction"}
        </Button>
      </form>
    </BranchDialog>
  );
}
