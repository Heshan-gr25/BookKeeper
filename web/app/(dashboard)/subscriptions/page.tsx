"use client";

import {
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Plus,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  getWorkspaceSubscription,
  listWorkspaceSubscriptionPayments,
  listWorkspaceSubscriptionPlans,
  submitBranchPayment,
} from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

export default function WorkspaceSubscriptionsPage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const canManageSubs = user?.permissions?.includes("subscriptions:admin") ?? false;

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [months, setMonths] = useState("1");
  const [reference, setReference] = useState("");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPayModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const currentSub = useQuery({
    queryKey: ["workspace", "subscription", tenant?.id],
    queryFn: () => getWorkspaceSubscription(accessToken!),
    enabled: Boolean(accessToken),
  });

  const plansQuery = useQuery({
    queryKey: ["workspace", "subscription-plans"],
    queryFn: () => listWorkspaceSubscriptionPlans(accessToken!),
    enabled: Boolean(accessToken),
  });

  const paymentsQuery = useQuery({
    queryKey: ["workspace", "subscription-payments", tenant?.id],
    queryFn: () => listWorkspaceSubscriptionPayments(accessToken!, tenant?.id),
    enabled: Boolean(accessToken && canManageSubs),
  });

  const submitPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!accessToken || !tenant?.id || !receiptFile) {
        throw new Error("Please attach a bank transfer receipt slip.");
      }
      return submitBranchPayment(
        accessToken,
        {
          branch: tenant.id,
          amount: Number(amount).toFixed(2),
          reference: reference.trim(),
          months,
        },
        receiptFile,
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace", "subscription-payments"] });
      queryClient.invalidateQueries({ queryKey: ["workspace", "subscription"] });
      setAmount("");
      setReference("");
      setReceiptFile(null);
      setPayModalOpen(false);
      setFeedback({
        kind: "ok",
        text: "Renewal payment submitted for Product Owner verification.",
      });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not submit renewal payment.",
      }),
  });

  const sub = currentSub.data;
  const payments = paymentsQuery.data?.payments ?? [];
  const plans = (plansQuery.data?.plans ?? []).filter((p) => p.is_active);
  const pendingCount = payments.filter(
    (p) => p.status === "pending" || p.status === "awaiting_verification",
  ).length;

  const isActive = sub?.status === "active";

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5">
      <PageHeader
        title="Subscriptions"
        subtitle="Track your firm plan, renewal dates, and submit bank transfer renewal payments."
        actions={
          canManageSubs ? (
            <Button variant="primary" onClick={() => setPayModalOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Submit renewal payment
            </Button>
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
            className="rounded-md p-1 opacity-70 hover:opacity-100"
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
              Current plan
            </p>
            <p className="text-lg font-bold capitalize text-[#16261e]">
              {currentSub.isLoading ? "Loading…" : sub?.plan || "Standard"}
            </p>
            <p className={`text-[11px] font-semibold capitalize ${isActive ? "text-[#056b4b]" : "text-[#d97706]"}`}>
              {sub?.status || "Active"}
            </p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
            <CreditCard className="h-4 w-4" />
          </div>
        </Card>

        <Card className="flex items-start justify-between gap-3 p-4">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
              Renewal date
            </p>
            <p className="font-mono text-lg font-bold tabular-nums text-[#16261e]">
              {sub?.current_period_end ? sub.current_period_end.slice(0, 10) : "—"}
            </p>
            <p className="text-[11px] text-[#7c8982]">
              {sub?.read_only ? "Read-only mode active" : "Full workspace access"}
            </p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#e9f0ec] text-[#16261e]">
            <CalendarClock className="h-4 w-4" />
          </div>
        </Card>

        <Card className="flex items-start justify-between gap-3 p-4">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6b7d73]">
              Pending verification
            </p>
            <p className="font-mono text-lg font-bold tabular-nums text-[#16261e]">
              {pendingCount}
            </p>
            <p className="text-[11px] text-[#7c8982]">
              {payments.length} total recorded payments
            </p>
          </div>
          <div
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
              pendingCount > 0 ? "bg-[#fef3c7] text-[#d97706]" : "bg-[#eaf6ef] text-[#07865e]"
            }`}
          >
            {pendingCount > 0 ? <Clock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
          </div>
        </Card>
      </section>

      {/* Available Plans */}
      {plans.length > 0 && (
        <Card className="space-y-3">
          <div>
            <h2 className="text-sm font-bold text-[#16261e]">Available plans</h2>
            <p className="text-xs text-[#6b7d73]">
              Standard subscription tiers available for your branches.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className="flex flex-col justify-between rounded-xl border border-[#e3ece7] bg-[#fbfdfb] p-4"
              >
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-[#056b4b]">
                    {plan.name}
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#16261e]">
                    {formatLKR(plan.price_lkr)}
                    <span className="ml-1 font-sans text-[11px] font-normal text-[#6b7d73]">
                      / {plan.billing_interval}
                    </span>
                  </p>
                  {plan.description && (
                    <p className="mt-2 text-xs text-[#5c6f64]">{plan.description}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Payment History */}
      {canManageSubs && (
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#16261e]">Payment history</h2>
              <p className="text-xs text-[#6b7d73]">
                Bank transfer receipts submitted for renewal verification.
              </p>
            </div>
          </div>

          {paymentsQuery.isLoading ? (
            <div className="space-y-2 py-4">
              <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
              <div className="h-10 animate-pulse rounded-xl bg-[#f1f6f3]" />
            </div>
          ) : payments.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#dce5e0] bg-[#fbfdfb] px-6 py-10 text-center">
              <p className="text-sm font-semibold text-[#16261e]">No renewal payments recorded yet</p>
              <p className="mt-1 max-w-sm text-xs text-[#6b7d73]">
                Submit a bank transfer slip when renewing your firm or branch subscription.
              </p>
              <div className="mt-4">
                <Button variant="primary" onClick={() => setPayModalOpen(true)}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Submit renewal payment
                </Button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
                  <tr>
                    <th className="px-4 py-3">Submitted</th>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3">Period</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f0]">
                  {payments.map((p) => {
                    const verified = p.status === "verified";
                    const rejected = p.status === "rejected";
                    return (
                      <tr key={p.id} className="hover:bg-[#fafcfb]">
                        <td className="px-4 py-3 font-mono text-xs text-[#4a5c53]">
                          {p.created_at ? p.created_at.slice(0, 10) : "—"}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#16261e]">
                          {p.reference_number || "—"}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#4a5c53]">
                          {p.period_months} {p.period_months === 1 ? "month" : "months"}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#16261e]">
                          {formatLKR(p.amount_lkr)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                              verified
                                ? "bg-[#e9f6ef] text-[#056b4b]"
                                : rejected
                                  ? "bg-[#fdf2f4] text-[#a32035]"
                                  : "bg-[#fef3c7] text-[#b45309]"
                            }`}
                          >
                            {p.status.replace(/_/g, " ")}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Centered Modal: Submit Renewal Payment */}
      {payModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#16261e]/35 p-4 backdrop-blur-[2px]"
          onClick={() => setPayModalOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#e3ece7] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#eef3f0] px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eaf6ef] text-[#07865e]">
                  <CreditCard className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#16261e]">Submit renewal payment</h2>
                  <p className="text-xs text-[#6b7d73]">
                    Attach your bank transfer slip for Product Owner verification.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPayModalOpen(false)}
                className="rounded-lg p-1.5 text-[#6b7d73] hover:bg-[#f5f8f6]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitPaymentMutation.mutate();
              }}
            >
              <div className="space-y-4 px-6 py-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                      Amount (LKR) *
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="1"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="15000.00"
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                      Renewal period
                    </span>
                    <CustomSelect
                      variant="form"
                      ariaLabel="Renewal period"
                      value={months}
                      onChange={setMonths}
                      options={[
                        { value: "1", label: "1 month" },
                        { value: "3", label: "3 months" },
                        { value: "6", label: "6 months" },
                        { value: "12", label: "12 months" },
                      ]}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Bank transfer reference *
                  </label>
                  <Input
                    required
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. SLIP-2026-88412"
                    className="font-mono"
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                    Payment receipt slip *
                  </span>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#cfe0d7] bg-[#f8fbf9] px-4 py-6 text-center transition-colors hover:border-[#07865e]">
                    <Upload className="mb-1.5 h-5 w-5 text-[#07865e]" />
                    <span className="text-xs font-semibold text-[#16261e]">
                      {receiptFile ? receiptFile.name : "Click to upload receipt (PNG, JPG, PDF)"}
                    </span>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      required
                      className="hidden"
                      onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#eef3f0] bg-[#f8faf9] px-6 py-3.5">
                <Button type="button" variant="secondary" onClick={() => setPayModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={submitPaymentMutation.isPending}>
                  {submitPaymentMutation.isPending ? "Submitting..." : "Submit payment"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
