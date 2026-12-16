"use client";

import { CheckCircle2, Landmark, Plus, Scale, Upload, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  createBankStatementLines,
  getBankReconciliation,
  matchBankStatementLine,
  type BankStatementLineItem,
} from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

export default function BankReconciliationPage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const canReconcile = user?.permissions?.includes("bank:reconcile") ?? false;

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [stmtDate, setStmtDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const query = useQuery({
    queryKey: ["workspace", "bank-reconciliation", tenant?.id],
    queryFn: () => getBankReconciliation(accessToken!),
    enabled: Boolean(accessToken),
  });

  const addMutation = useMutation({
    mutationFn: (
      lines: {
        statement_date: string;
        description: string;
        reference?: string;
        amount: string;
        direction: "credit" | "debit";
      }[]
    ) => createBankStatementLines(accessToken!, lines),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "bank-reconciliation"] });
      setDescription("");
      setReference("");
      setAmount("");
      setDrawerOpen(false);
      setFeedback({ kind: "ok", text: "Statement line(s) added." });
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

  const handleCSVUpload = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const rows = text
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
    const parsed: {
      statement_date: string;
      description: string;
      reference?: string;
      amount: string;
      direction: "credit" | "debit";
    }[] = [];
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
    if (!parsed.length) {
      setFeedback({ kind: "err", text: "No valid CSV rows found. Expected: Date,Description,Reference,Amount" });
      return;
    }
    addMutation.mutate(parsed);
  };

  const visibleLines = useMemo(() => {
    const lines = query.data?.statement_lines ?? [];
    if (statusFilter === "all") return lines;
    return lines.filter((l) => l.status === statusFilter);
  }, [query.data?.statement_lines, statusFilter]);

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
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-[#d6e2dc] bg-white px-3.5 py-2 text-xs font-semibold text-[#16261e] transition-colors hover:bg-[#f5f8f6]">
                <Upload className="h-3.5 w-3.5" />
                Import CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => void handleCSVUpload(e.target.files?.[0] ?? null)}
                />
              </label>
              <Button variant="primary" onClick={() => setDrawerOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add statement line
              </Button>
            </div>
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
            <p className="text-[11px] text-[#7c8982]">
              {(query.data?.statement_lines ?? []).length} statement lines
            </p>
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
                ["all", "All lines"],
                ["unmatched", "Unmatched"],
                ["matched", "Matched"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  statusFilter === val
                    ? "bg-white text-[#056b4b] shadow-sm"
                    : "text-[#5c6f64] hover:text-[#16261e]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {query.isLoading ? (
          <p className="py-6 text-sm text-[#6b7d73]">Loading bank statement lines…</p>
        ) : visibleLines.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#dce5e0] py-12 text-center">
            <p className="text-sm font-semibold text-[#16261e]">No bank statement lines yet</p>
            <p className="mt-1 text-xs text-[#6b7d73]">
              Import a bank statement CSV or add statement lines manually to start reconciling.
            </p>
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
                {visibleLines.map((line: BankStatementLineItem) => (
                  <tr key={line.id} className="hover:bg-[#fafcfb]">
                    <td className="px-4 py-3 text-xs">{line.statement_date}</td>
                    <td className="px-4 py-3 text-xs font-medium text-[#16261e]">{line.description}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#4a5c53]">
                      {line.reference || "—"}
                    </td>
                    <td className="px-4 py-3 text-xs capitalize text-[#4a5c53]">
                      {line.direction === "credit" ? "Deposit" : "Withdrawal"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold">
                      {formatLKR(line.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={line.status === "matched" ? "active" : "draft"} />
                    </td>
                    {canReconcile && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={matchMutation.isPending}
                          onClick={() =>
                            matchMutation.mutate({
                              lineId: line.id,
                              matched: line.status !== "matched",
                            })
                          }
                          className={
                            line.status === "matched"
                              ? "rounded-lg border border-[#d6e2dc] px-2.5 py-1 text-xs font-medium text-[#4a5c53] hover:bg-[#f5f8f6]"
                              : "rounded-lg bg-[#07865e] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#056b4b]"
                          }
                        >
                          {line.status === "matched" ? "Unmatch" : "Match"}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30">
          <div className="flex h-full w-full max-w-md flex-col bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#16261e]">Add bank statement line</h2>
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
              className="space-y-4"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Statement date</label>
                <Input type="date" required value={stmtDate} onChange={(e) => setStmtDate(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Description</label>
                <Input required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. POS Card Settlement" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Reference</label>
                <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. CHQ-482910" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="mb-1 block text-xs font-semibold text-[#4a5c53]">Type</span>
                  <CustomSelect
                    variant="form"
                    ariaLabel="Statement line type"
                    value={direction}
                    onChange={(v) => setDirection(v as "credit" | "debit")}
                    options={[
                      { value: "credit", label: "Deposit (Credit)" },
                      { value: "debit", label: "Withdrawal (Debit)" },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4a5c53]">Amount (LKR)</label>
                  <Input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={addMutation.isPending}>
                  {addMutation.isPending ? "Saving..." : "Add line"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
