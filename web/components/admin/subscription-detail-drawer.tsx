"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CreditCard, Plus, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  adminGetSubscription,
  adminListSubscriptionPayments,
  adminRecordSubscriptionPayment,
  adminRejectSubscriptionPayment,
  adminUpdateSubscriptionStatus,
  adminUpsertSubscription,
  adminVerifySubscriptionPayment,
  uploadSubscriptionReceipt,
} from "@/lib/api/admin";
import type {
  AdminSubscriptionSummary,
  SubscriptionItem,
  SubscriptionPaymentItem,
  SubscriptionPlanItem,
} from "@/lib/api/types";
import { CustomSelect } from "../ui/custom-select";
import { Drawer } from "../ui/drawer";
import { Button, Input, StatusBadge } from "../ui/primitives";
import { formatDateShort, formatDateTime, formatLKR } from "./admin-types";

interface SubscriptionDetailDrawerProps {
  firm: AdminSubscriptionSummary | null;
  accessToken: string;
  plans: SubscriptionPlanItem[];
  onClose: () => void;
  onChanged: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SubscriptionDetailDrawer({
  firm,
  accessToken,
  plans,
  onClose,
  onChanged,
  onNotify,
}: SubscriptionDetailDrawerProps) {
  const [currentSub, setCurrentSub] = useState<SubscriptionItem | null>(null);
  const [payments, setPayments] = useState<SubscriptionPaymentItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [plan, setPlan] = useState("standard");
  const [periodDays, setPeriodDays] = useState("30");
  const [savingPlan, setSavingPlan] = useState(false);

  const [amountLkr, setAmountLkr] = useState("3000");
  const [paymentMethod, setPaymentMethod] = useState("bank_transfer");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [periodMonths, setPeriodMonths] = useState("1");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [recordingPayment, setRecordingPayment] = useState(false);

  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const loadFirmDetails = useCallback(async () => {
    if (!firm) return;
    setLoading(true);
    try {
      const [subRes, payRes] = await Promise.all([
        adminGetSubscription(accessToken, firm.tenant_id),
        adminListSubscriptionPayments(accessToken, firm.tenant_id),
      ]);
      setCurrentSub(subRes ?? null);
      if (subRes) {
        setPlan(subRes.plan);
        setAmountLkr(subRes.monthly_price_lkr);
      } else {
        setPlan(plans[0]?.id ?? "standard");
        setAmountLkr(plans[0]?.price_lkr ?? "3000");
      }
      setPayments(payRes.payments ?? []);
    } catch {
      setCurrentSub(null);
      setPayments([]);
    } finally {
      setLoading(false);
    }
  }, [accessToken, firm, plans]);

  useEffect(() => {
    if (firm) {
      void loadFirmDetails();
    }
  }, [firm, loadFirmDetails]);

  async function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    if (!firm) return;
    setSavingPlan(true);
    try {
      const selectedPlan = plans.find((p) => p.id === plan);
      await adminUpsertSubscription(accessToken, {
        tenant_id: firm.tenant_id,
        plan,
        status: "active",
        monthly_price_lkr: selectedPlan?.price_lkr,
        period_days: Math.max(1, Number(periodDays) || 30),
      });
      onNotify(`Updated ${firm.firm_name} to ${selectedPlan?.label ?? plan}.`);
      await loadFirmDetails();
      onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save plan.", true);
    } finally {
      setSavingPlan(false);
    }
  }

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    if (!firm) return;
    setRecordingPayment(true);
    try {
      let receiptUrl = "";
      if (receiptFile) {
        const up = await uploadSubscriptionReceipt(accessToken, receiptFile);
        receiptUrl = up.receipt_url;
      }
      await adminRecordSubscriptionPayment(accessToken, {
        tenant_id: firm.tenant_id,
        amount_lkr: amountLkr.trim(),
        payment_method: paymentMethod,
        reference_number: referenceNumber.trim() || `MANUAL-${Date.now()}`,
        receipt_url: receiptUrl || undefined,
        period_months: Math.max(1, Number(periodMonths) || 1),
      });
      onNotify("Payment recorded and awaiting verification.");
      setReferenceNumber("");
      setReceiptFile(null);
      await loadFirmDetails();
      onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to record payment.", true);
    } finally {
      setRecordingPayment(false);
    }
  }

  async function handleVerify(paymentId: string) {
    if (!firm) return;
    try {
      await adminVerifySubscriptionPayment(accessToken, firm.tenant_id, paymentId);
      onNotify("Payment verified and subscription extended.");
      await loadFirmDetails();
      onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to verify payment.", true);
    }
  }

  async function handleReject(paymentId: string) {
    if (!firm) return;
    if (!rejectionReason.trim()) {
      onNotify("Enter a rejection reason first.", true);
      return;
    }
    try {
      await adminRejectSubscriptionPayment(accessToken, firm.tenant_id, paymentId, rejectionReason.trim());
      onNotify("Payment rejected.");
      setRejectingId(null);
      setRejectionReason("");
      await loadFirmDetails();
      onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to reject payment.", true);
    }
  }

  async function handleToggleSuspend() {
    if (!firm || !currentSub) return;
    const nextStatus = currentSub.status === "suspended" ? "active" : "suspended";
    try {
      await adminUpdateSubscriptionStatus(accessToken, firm.tenant_id, nextStatus);
      onNotify(
        nextStatus === "suspended"
          ? `${firm.firm_name} suspended (read-only mode).`
          : `${firm.firm_name} reactivated.`
      );
      await loadFirmDetails();
      onChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update status.", true);
    }
  }

  return (
    <Drawer
      open={Boolean(firm)}
      onClose={onClose}
      title={firm?.firm_name ?? "Subscription"}
      subtitle={firm ? `${firm.domain} · Tenant ${firm.tenant_id.slice(0, 8)}…` : undefined}
      headerBadge={
        currentSub ? (
          <StatusBadge status={currentSub.status} />
        ) : firm ? (
          <StatusBadge status={firm.status} />
        ) : null
      }
    >
      {loading ? (
        <div className="space-y-3">
          <div className="h-20 animate-pulse rounded-xl bg-[#eff4f1]" />
          <div className="h-44 animate-pulse rounded-xl bg-[#eff4f1]" />
          <div className="h-44 animate-pulse rounded-xl bg-[#eff4f1]" />
        </div>
      ) : (
        <div className="space-y-5">
          {/* Current Status Summary */}
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-3.5">
            <div>
              <div className="text-[11px] font-semibold text-[#6b7d73]">Active Plan</div>
              <div className="mt-1 text-sm font-bold capitalize text-[#16261e]">
                {currentSub?.plan ?? "Unassigned"}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-[#6b7d73]">Monthly Rate</div>
              <div className="mt-1 text-sm font-bold text-[#16261e]">
                {currentSub ? formatLKR(currentSub.monthly_price_lkr) : "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-[#6b7d73]">Valid Until</div>
              <div className="mt-1 text-sm font-bold text-[#16261e]">
                {currentSub ? formatDateShort(currentSub.current_period_end) : "—"}
              </div>
            </div>
          </div>

          {currentSub && (
            <div className="flex items-center justify-between rounded-xl border border-[#e8efeb] bg-white px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs text-[#5c6f64]">
                {currentSub.status === "suspended" ? (
                  <ShieldAlert className="h-4 w-4 text-[#b91c1c]" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-[#07865e]" />
                )}
                <span>
                  {currentSub.status === "suspended"
                    ? "Write access suspended (read-only)."
                    : "Write access enabled."}
                </span>
              </div>
              <Button
                size="sm"
                variant={currentSub.status === "suspended" ? "primary" : "danger"}
                onClick={() => void handleToggleSuspend()}
              >
                {currentSub.status === "suspended" ? "Reactivate" : "Suspend"}
              </Button>
            </div>
          )}

          {/* Assign / Change Plan */}
          <form
            onSubmit={(e) => void handleSavePlan(e)}
            className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4"
          >
            <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16261e]">
              <CreditCard className="h-4 w-4 text-[#07865e]" />
              Assign or Change Plan
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Plan Tier</label>
              <CustomSelect
                ariaLabel="Plan Tier"
                value={plan}
                options={plans.map((p) => ({
                  value: p.id,
                  label: `${p.label} — ${p.summary}`,
                }))}
                onChange={(val) => {
                  setPlan(val);
                  const found = plans.find((p) => p.id === val);
                  if (found) setAmountLkr(found.price_lkr);
                }}
                variant="form"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
                Billing Period (days)
              </label>
              <Input
                type="number"
                min="1"
                value={periodDays}
                onChange={(e) => setPeriodDays(e.target.value)}
                required
              />
            </div>
            <Button type="submit" variant="primary" className="w-full" disabled={savingPlan}>
              {savingPlan ? "Saving..." : "Save plan"}
            </Button>
          </form>

          {/* Record Manual Payment */}
          <form
            onSubmit={(e) => void handleRecordPayment(e)}
            className="space-y-3 rounded-xl border border-[#e8efeb] bg-white p-4"
          >
            <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#16261e]">
              <Plus className="h-4 w-4 text-[#07865e]" />
              Record Manual Payment
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Amount (LKR)</label>
                <Input
                  type="number"
                  min="1"
                  step="0.01"
                  value={amountLkr}
                  onChange={(e) => setAmountLkr(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Months</label>
                <Input
                  type="number"
                  min="1"
                  max="24"
                  value={periodMonths}
                  onChange={(e) => setPeriodMonths(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Method</label>
                <CustomSelect
                  ariaLabel="Payment method"
                  value={paymentMethod}
                  options={[
                    { value: "bank_transfer", label: "Bank transfer" },
                    { value: "cash", label: "Cash" },
                    { value: "cheque", label: "Cheque" },
                  ]}
                  onChange={setPaymentMethod}
                  variant="form"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Reference #</label>
                <Input
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="e.g. BOC-2026-0091"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">
                Receipt Slip (PDF / PNG / JPG, optional)
              </label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-[#5c6f64] file:mr-2 file:rounded-lg file:border file:border-[#dce5e0] file:bg-[#f8fbf9] file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-[#1b2b25]"
              />
            </div>
            <Button type="submit" variant="secondary" className="w-full" disabled={recordingPayment}>
              {recordingPayment ? "Recording..." : "Record payment"}
            </Button>
          </form>

          {/* Payment History */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold tracking-[0.04em] text-[#6b7d73] uppercase">
              Payment History ({payments.length})
            </h3>
            {payments.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#dce5e0] bg-[#fbfcfb] p-4 text-center text-xs text-[#6b7d73]">
                No payments recorded yet.
              </p>
            ) : (
              payments.map((pay) => (
                <div
                  key={pay.id}
                  className="rounded-xl border border-[#e8efeb] bg-white p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#16261e]">{formatLKR(pay.amount_lkr)}</span>
                    <StatusBadge status={pay.status ?? "pending"} />
                  </div>
                  <div className="mt-1 text-[#6b7d73]">
                    {pay.payment_method.replace(/_/g, " ")} · Ref{" "}
                    <code className="rounded bg-[#f2f5f3] px-1 text-[#2b3d33]">
                      {pay.reference_number || "—"}
                    </code>{" "}
                    · {pay.period_months} mo · {formatDateTime(pay.paid_at)}
                  </div>
                  {pay.rejection_reason && (
                    <p className="mt-1 text-[#b91c1c]">Reason: {pay.rejection_reason}</p>
                  )}
                  {pay.status === "pending" && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="primary" onClick={() => void handleVerify(pay.id)}>
                        Verify &amp; Extend
                      </Button>
                      {rejectingId === pay.id ? (
                        <div className="flex flex-1 items-center gap-1.5">
                          <Input
                            value={rejectionReason}
                            onChange={(e) => setRejectionReason(e.target.value)}
                            placeholder="Rejection reason..."
                            className="h-8 text-xs"
                          />
                          <Button size="sm" variant="danger" onClick={() => void handleReject(pay.id)}>
                            Confirm
                          </Button>
                        </div>
                      ) : (
                        <Button size="sm" variant="danger" onClick={() => setRejectingId(pay.id)}>
                          Reject
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
