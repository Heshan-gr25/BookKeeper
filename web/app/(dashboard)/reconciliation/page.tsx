"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Plus,
  Scale,
  Search,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  createBankStatementLines,
  getBankReconciliation,
  matchBankStatementLine,
  type BankStatementLineItem,
} from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { formatLKR } from "@/components/admin/admin-types";

type ParsedStatementRow = {
  statement_date: string;
  description: string;
  reference?: string;
  amount: string;
  direction: "credit" | "debit";
};

function parseStatementCsv(text: string): ParsedStatementRow[] {
  const rows = text
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter(Boolean);
  const parsed: ParsedStatementRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const cols = rows[i].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && cols[0].toLowerCase().includes("date")) continue;
    if (cols.length < 3) continue;
    const rawAmt = parseFloat(cols[3] || cols[2]);
    if (!Number.isFinite(rawAmt) || rawAmt === 0) continue;
    parsed.push({
      statement_date: cols[0],
      description: cols[1] || "Bank statement item",
      reference: cols[2] || "",
      amount: Math.abs(rawAmt).toFixed(2),
      direction: rawAmt >= 0 ? "credit" : "debit",
    });
  }
  return parsed;
}

export default function BankReconciliationPage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const canReconcile = user?.permissions?.includes("bank:reconcile") ?? false;

  const [statusFilter, setStatusFilter] = useState<"all" | "unmatched" | "matched">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [csvPreviewRows, setCsvPreviewRows] = useState<ParsedStatementRow[]>([]);
  const [csvError, setCsvError] = useState<string | null>(null);

  const [stmtDate, setStmtDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAddModalOpen(false);
        setCsvModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const query = useQuery({
    queryKey: ["workspace", "bank-reconciliation", tenant?.id],
    queryFn: () => getBankReconciliation(accessToken!),
    enabled: Boolean(accessToken),
  });

  const addMutation = useMutation({
    mutationFn: (lines: ParsedStatementRow[]) => createBankStatementLines(accessToken!, lines),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "bank-reconciliation"] });
      setDescription("");
      setReference("");
      setAmount("");
      setAddModalOpen(false);
      setCsvModalOpen(false);
      setCsvFileName(null);
      setCsvPreviewRows([]);
      setCsvError(null);
      setFeedback({
        kind: "ok",
        text:
          variables.length === 1
            ? "Bank statement line added."
            : `${variables.length} bank statement lines imported.`,
      });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not add statement line.",
      }),
  });

  const matchMutation = useMutation({
    mutationFn: (input: { lineId: string; matched: boolean }) =>
      matchBankStatementLine(accessToken!, input.lineId, input.matched),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "bank-reconciliation"] });
      setFeedback({ kind: "ok", text: "Reconciliation status updated." });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not update match status.",
      }),
  });

  const handleCSVSelect = async (file: File | null) => {
    if (!file) return;
    setCsvError(null);
    setCsvFileName(file.name);
    const text = await file.text();
    const parsed = parseStatementCsv(text);
    if (!parsed.length) {
      setCsvPreviewRows([]);
      setCsvError("No valid rows found. Expected columns: Date, Description, Reference, Amount.");
      return;
    }
    setCsvPreviewRows(parsed);
  };

  const allLines = useMemo(() => query.data?.statement_lines ?? [], [query.data?.statement_lines]);

  const visibleLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allLines.filter((line) => {
      if (statusFilter !== "all" && line.status !== statusFilter) return false;
      if (!q) return true;
      return (
        line.description.toLowerCase().includes(q) ||
        (line.reference ?? "").toLowerCase().includes(q) ||
        line.statement_date.toLowerCase().includes(q)
      );
    });
  }, [allLines, statusFilter, searchQuery]);

  const diffNum = Number(query.data?.difference ?? 0);
  const isReconciled = Math.abs(diffNum) < 0.005;

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5">
      <PageHeader
        title="Bank reconciliation"
        subtitle="Import bank statement lines and match them against your branch Bank Book."
        actions={
          canReconcile ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setCsvModalOpen(true)}>
                <Upload className="mr-1.5 h-4 w-4" />
                Import CSV
              </Button>
              <Button variant="primary" onClick={() => setAddModalOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add statement line
              </Button>
            </div>
          ) : undefined
        }
      />

      {feedback && (
        <Card
          className={`flex items-center justify-between gap-3 py-2.5 text-xs font-medium ${
            feedback.kind === "ok"
              ? "border-[#ccebd9] bg-[#e9f6ef] text-[#056b4b]"
              : "border-[#f3c6cc] bg-[#fdf2f4] text-[#a32035]"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded-md p-1 opacity-70 transition-opacity hover:opacity-100"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </Card>
      )}

      {/* 3-Card KPI Stat Row */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="flex items-start justify-between gap-3 p-4">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
              Statement balance
            </p>
            <p className="font-mono text-lg font-bold tabular-nums text-[#16261e]">
              {formatLKR(query.data?.statement_balance ?? "0.00")}
            </p>
            <p className="text-[11px] text-[#7c8982]">{allLines.length} statement lines</p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#e9f0ec] text-[#16261e]">
            <Landmark className="h-4 w-4" />
          </div>
        </Card>

        <Card className="flex items-start justify-between gap-3 p-4">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
              Cleared / matched
            </p>
            <p className="font-mono text-lg font-bold tabular-nums text-[#056b4b]">
              {formatLKR(query.data?.cleared_balance ?? "0.00")}
            </p>
            <p className="text-[11px] text-[#7c8982]">
              {query.data?.matched_count ?? 0} matched · {query.data?.unmatched_count ?? 0} unmatched
            </p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
            <CheckCircle2 className="h-4 w-4" />
          </div>
        </Card>

        <Card className="flex items-start justify-between gap-3 p-4">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
              Difference
            </p>
            <p
              className={`font-mono text-lg font-bold tabular-nums ${
                isReconciled ? "text-[#056b4b]" : "text-[#d97706]"
              }`}
            >
              {formatLKR(query.data?.difference ?? "0.00")}
            </p>
            <p className="text-[11px] text-[#7c8982]">
              {isReconciled ? "Reconciled" : "Unmatched items remaining"}
            </p>
          </div>
          <div
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
              isReconciled ? "bg-[#eaf6ef] text-[#07865e]" : "bg-[#fef3c7] text-[#d97706]"
            }`}
          >
            <Scale className="h-4 w-4" />
          </div>
        </Card>
      </section>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-[#edf3ef] p-1">
            {(
              [
                ["all", "All lines", allLines.length],
                ["unmatched", "Unmatched", query.data?.unmatched_count ?? 0],
                ["matched", "Matched", query.data?.matched_count ?? 0],
              ] as const
            ).map(([val, label, count]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  statusFilter === val
                    ? "bg-white text-[#056b4b] shadow-sm"
                    : "text-[#5c6f64] hover:text-[#16261e]"
                }`}
              >
                <span>{label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    statusFilter === val
                      ? "bg-[#e9f6ef] text-[#056b4b]"
                      : "bg-[#e1ebe5] text-[#5c6f64]"
                  }`}
                >
                  {count}
                </span>
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7c8982]" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search description or reference..."
              className="pl-9"
            />
          </div>
        </div>

        {query.isLoading ? (
          <div className="space-y-2.5 py-4">
            <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
            <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
            <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
          </div>
        ) : visibleLines.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#dce5e0] bg-[#fbfdfb] px-6 py-12 text-center">
            <div className="mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-[#eaf6ef] text-[#07865e]">
              <Landmark className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#16261e]">
              {allLines.length === 0 ? "No bank statement lines yet" : "No matching statement lines"}
            </p>
            <p className="mt-1 max-w-sm text-xs text-[#6b7d73]">
              {allLines.length === 0
                ? "Import a bank statement CSV or add statement lines manually to start reconciling against your Bank Book."
                : "Try adjusting your search query or switching the status filter."}
            </p>
            {allLines.length === 0 && canReconcile && (
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button variant="secondary" onClick={() => setCsvModalOpen(true)}>
                  <Upload className="mr-1.5 h-4 w-4" />
                  Import CSV
                </Button>
                <Button variant="primary" onClick={() => setAddModalOpen(true)}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Add statement line
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  {canReconcile && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef3f0]">
                {visibleLines.map((line: BankStatementLineItem) => {
                  const isCredit = line.direction === "credit";
                  const isMatched = line.status === "matched";
                  return (
                    <tr key={line.id} className="transition-colors hover:bg-[#fafcfb]">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#4a5c53]">
                        {line.statement_date}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-[#16261e]">
                        {line.description}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#4a5c53]">
                        {line.reference || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                            isCredit
                              ? "bg-[#eaf6ef] text-[#056b4b]"
                              : "bg-[#fdf2f4] text-[#a32035]"
                          }`}
                        >
                          {isCredit ? (
                            <ArrowDownLeft className="h-3 w-3" />
                          ) : (
                            <ArrowUpRight className="h-3 w-3" />
                          )}
                          {isCredit ? "Deposit" : "Withdrawal"}
                        </span>
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums ${
                          isCredit ? "text-[#056b4b]" : "text-[#16261e]"
                        }`}
                      >
                        {isCredit ? "+" : "-"}
                        {formatLKR(line.amount)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            isMatched
                              ? "bg-[#e9f6ef] text-[#056b4b]"
                              : "bg-[#fef3c7] text-[#b45309]"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isMatched ? "bg-[#07865e]" : "bg-[#d97706]"
                            }`}
                          />
                          {isMatched ? "Matched" : "Unmatched"}
                        </span>
                      </td>
                      {canReconcile && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={matchMutation.isPending}
                            onClick={() =>
                              matchMutation.mutate({
                                lineId: line.id,
                                matched: !isMatched,
                              })
                            }
                            className={
                              isMatched
                                ? "rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-semibold text-[#4a5c53] transition-colors hover:bg-[#f5f8f6]"
                                : "rounded-lg bg-[#07865e] px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-[#056b4b]"
                            }
                          >
                            {isMatched ? "Unmatch" : "Match"}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Centered Modal: Add Bank Statement Line */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#16261e]/35 p-4 backdrop-blur-[2px]"
          onClick={() => setAddModalOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#e3ece7] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#eef3f0] px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
                  <Landmark className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#16261e]">Add bank statement line</h2>
                  <p className="text-xs text-[#6b7d73]">
                    Record an entry from your bank statement to match against the Bank Book.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg p-1.5 text-[#6b7d73] transition-colors hover:bg-[#f5f8f6] hover:text-[#16261e]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                addMutation.mutate([
                  {
                    statement_date: stmtDate,
                    description: description.trim(),
                    reference: reference.trim() || undefined,
                    amount: Number(amount).toFixed(2),
                    direction,
                  },
                ]);
              }}
            >
              <div className="space-y-4 px-6 py-5">
                {/* Segmented Direction Toggle */}
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Movement type
                  </span>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#f1f6f3] p-1">
                    <button
                      type="button"
                      onClick={() => setDirection("credit")}
                      className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                        direction === "credit"
                          ? "bg-white text-[#056b4b] shadow-sm"
                          : "text-[#5c6f64] hover:text-[#16261e]"
                      }`}
                    >
                      <ArrowDownLeft className="h-3.5 w-3.5" />
                      Deposit (Credit)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirection("debit")}
                      className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                        direction === "debit"
                          ? "bg-white text-[#a32035] shadow-sm"
                          : "text-[#5c6f64] hover:text-[#16261e]"
                      }`}
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                      Withdrawal (Debit)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                      Statement date
                    </label>
                    <Input
                      type="date"
                      required
                      value={stmtDate}
                      onChange={(e) => setStmtDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                      Amount (LKR)
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-[#7c8982]">
                        LKR
                      </span>
                      <Input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0.00"
                        className="pl-11 font-mono tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Description
                  </label>
                  <Input
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. POS Card Settlement — Batch #42"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Reference <span className="font-normal text-[#7c8982]">(optional)</span>
                  </label>
                  <Input
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. CHQ-482910 or SLIP-9912"
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#eef3f0] bg-[#f8faf9] px-6 py-3.5">
                <Button type="button" variant="secondary" onClick={() => setAddModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={addMutation.isPending}>
                  {addMutation.isPending ? "Saving..." : "Add statement line"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Centered Modal: Import Statement CSV */}
      {csvModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#16261e]/35 p-4 backdrop-blur-[2px]"
          onClick={() => setCsvModalOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#e3ece7] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#eef3f0] px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#16261e]">Import bank statement CSV</h2>
                  <p className="text-xs text-[#6b7d73]">
                    Upload a CSV export from your bank to import statement lines in bulk.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="rounded-lg p-1.5 text-[#6b7d73] transition-colors hover:bg-[#f5f8f6] hover:text-[#16261e]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#cfe0d7] bg-[#f8fbf9] px-4 py-8 text-center transition-colors hover:border-[#07865e] hover:bg-[#f1f8f4]">
                <div className="mb-2 grid h-10 w-10 place-items-center rounded-xl bg-white text-[#07865e] shadow-sm">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="text-xs font-semibold text-[#16261e]">
                  {csvFileName ? csvFileName : "Click to choose a CSV file"}
                </p>
                <p className="mt-1 text-[11px] text-[#6b7d73]">
                  Columns: <span className="font-mono">Date, Description, Reference, Amount</span>{" "}
                  (positive = deposit, negative = withdrawal)
                </p>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => void handleCSVSelect(e.target.files?.[0] ?? null)}
                />
              </label>

              {csvError && (
                <div className="rounded-xl border border-[#f3c6cc] bg-[#fdf2f4] px-3.5 py-2.5 text-xs font-medium text-[#a32035]">
                  {csvError}
                </div>
              )}

              {csvPreviewRows.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#056b4b]">
                    Ready to import {csvPreviewRows.length} statement{" "}
                    {csvPreviewRows.length === 1 ? "line" : "lines"}
                  </p>
                  <div className="max-h-40 overflow-y-auto rounded-xl border border-[#e8eeea]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#f5f8f6] text-[11px] font-semibold text-[#4a5c53]">
                        <tr>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Description</th>
                          <th className="px-3 py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#eef3f0]">
                        {csvPreviewRows.slice(0, 5).map((row, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-1.5 font-mono text-[11px] text-[#4a5c53]">
                              {row.statement_date}
                            </td>
                            <td className="truncate px-3 py-1.5 text-[#16261e]">
                              {row.description}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                              {row.direction === "credit" ? "+" : "-"}
                              {formatLKR(row.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#eef3f0] bg-[#f8faf9] px-6 py-3.5">
              <Button type="button" variant="secondary" onClick={() => setCsvModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={csvPreviewRows.length === 0 || addMutation.isPending}
                onClick={() => addMutation.mutate(csvPreviewRows)}
              >
                {addMutation.isPending
                  ? "Importing..."
                  : `Import ${csvPreviewRows.length || ""} lines`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
