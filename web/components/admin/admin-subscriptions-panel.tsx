"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CreditCard, Plus, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { CustomSelect } from "../ui/custom-select";
import {
  adminGetSubscription,
  adminListExpiringSubscriptions,
  adminListSubscriptionPayments,
  adminRecordSubscriptionPayment,
  adminRejectSubscriptionPayment,
  adminUpdateSubscriptionStatus,
  adminUpsertSubscription,
  adminVerifySubscriptionPayment,
  listSubscriptionPlans,
  uploadSubscriptionReceipt,
  type AuthTenant,
  type SubscriptionItem,
  type SubscriptionPaymentItem,
  type SubscriptionPlanItem,
} from "../../lib/api/client";
import { appConfig } from "../../lib/config";
import {
  adminCardStyle,
  adminInputStyle,
  adminTableHeaderStyle,
  formatDateShort,
  formatDateTime,
  formatLKR,
  getStatusPillStyle,
  PLAN_CATALOG,
} from "./admin-types";

interface AdminSubscriptionsPanelProps {
  accessToken: string;
  firms: AuthTenant[];
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AdminSubscriptionsPanel({ accessToken, firms, onNotify }: AdminSubscriptionsPanelProps) {
  const [selectedTenantId, setSelectedTenantId] = useState<string>(firms[0]?.id ?? "");
  const [expiring, setExpiring] = useState<SubscriptionItem[]>([]);
  const [currentSub, setCurrentSub] = useState<SubscriptionItem | null>(null);
  const [payments, setPayments] = useState<SubscriptionPaymentItem[]>([]);
  const [loadingSub, setLoadingSub] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [recordingPayment, setRecordingPayment] = useState(false);

  // Plan catalog from backend (falls back to PLAN_CATALOG until loaded)
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>(
    PLAN_CATALOG.map((p) => ({ id: p.id, label: p.label, price_lkr: p.priceLKR, summary: p.summary }))
  );

  // Plan assignment form
  const [plan, setPlan] = useState<"starter" | "professional" | "business" | "enterprise">("professional");
  const [periodDays, setPeriodDays] = useState("30");

  // Manual payment form
  const [amountLkr, setAmountLkr] = useState("15000");
  const [paymentMethod, setPaymentMethod] = useState("bank_transfer");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [periodMonths, setPeriodMonths] = useState("1");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  // Inline rejection reason state
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const firmNameById = new Map(firms.map((f) => [f.id, f.name]));

  useEffect(() => {
    if (!selectedTenantId && firms.length > 0) {
      setSelectedTenantId(firms[0].id);
    }
  }, [firms, selectedTenantId]);

  const loadExpiring = useCallback(async () => {
    try {
      const res = await adminListExpiringSubscriptions(accessToken, 30);
      setExpiring(res.subscriptions ?? []);
    } catch {
      // Non-fatal if no expiring subscriptions exist yet.
    }
  }, [accessToken]);

  const loadTenantSubscription = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setLoadingSub(true);
    try {
      const [subRes, payRes] = await Promise.all([
        adminGetSubscription(accessToken, tenantId).catch(() => null),
        adminListSubscriptionPayments(accessToken, tenantId).catch(() => ({ payments: [] })),
      ]);
      setCurrentSub(subRes);
      setPayments(payRes.payments ?? []);
      if (subRes?.plan && ["starter", "professional", "business", "enterprise"].includes(subRes.plan)) {
        setPlan(subRes.plan as "starter" | "professional" | "business" | "enterprise");
      }
    } finally {
      setLoadingSub(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadExpiring();
    listSubscriptionPlans(accessToken)
      .then((res) => {
        if (res.plans?.length) setPlans(res.plans);
      })
      .catch(() => {
        // Keep fallback catalog if endpoint unavailable.
      });
  }, [accessToken, loadExpiring]);

  useEffect(() => {
    if (selectedTenantId) {
      void loadTenantSubscription(selectedTenantId);
    }
  }, [selectedTenantId, loadTenantSubscription]);

  async function handleAssignPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTenantId) return;
    setSavingPlan(true);
    try {
      const selectedPlanMeta = plans.find((p) => p.id === plan);
      await adminUpsertSubscription(accessToken, {
        tenant_id: selectedTenantId,
        plan,
        status: "active",
        monthly_price_lkr: selectedPlanMeta?.price_lkr ?? "15000",
        period_days: Math.max(1, Number(periodDays) || 30),
      });
      onNotify(`Subscription plan updated to ${plan}.`);
      await Promise.all([loadTenantSubscription(selectedTenantId), loadExpiring()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not update subscription plan.", true);
    } finally {
      setSavingPlan(false);
    }
  }

  async function handleRecordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTenantId) return;
    if (!referenceNumber.trim()) {
      onNotify("Enter a bank transfer or receipt reference number.", true);
      return;
    }
    setRecordingPayment(true);
    try {
      let receiptUrl: string | undefined;
      if (receiptFile) {
        const uploaded = await uploadSubscriptionReceipt(accessToken, receiptFile);
        receiptUrl = uploaded.receipt_url;
      }
      await adminRecordSubscriptionPayment(accessToken, {
        tenant_id: selectedTenantId,
        amount_lkr: amountLkr.trim() || "15000",
        payment_method: paymentMethod,
        reference_number: referenceNumber.trim(),
        receipt_url: receiptUrl,
        period_months: Math.max(1, Number(periodMonths) || 1),
      });
      setReferenceNumber("");
      setReceiptFile(null);
      onNotify("Payment verified and billing period extended.");
      await Promise.all([loadTenantSubscription(selectedTenantId), loadExpiring()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not record payment.", true);
    } finally {
      setRecordingPayment(false);
    }
  }

  async function handleToggleSubStatus(nextStatus: "active" | "suspended") {
    if (!selectedTenantId) return;
    try {
      await adminUpdateSubscriptionStatus(accessToken, selectedTenantId, nextStatus);
      onNotify(`Subscription marked ${nextStatus}.`);
      await Promise.all([loadTenantSubscription(selectedTenantId), loadExpiring()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not update subscription status.", true);
    }
  }

  async function handleVerifyPayment(paymentId: string) {
    if (!selectedTenantId) return;
    try {
      await adminVerifySubscriptionPayment(accessToken, paymentId, selectedTenantId);
      onNotify("Payment verified and subscription extended.");
      await Promise.all([loadTenantSubscription(selectedTenantId), loadExpiring()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not verify payment.", true);
    }
  }

  async function handleRejectPayment(paymentId: string) {
    if (!selectedTenantId) return;
    const reason = rejectionReason.trim() || "Receipt verification failed";
    try {
      await adminRejectSubscriptionPayment(accessToken, paymentId, selectedTenantId, reason);
      setRejectingId(null);
      setRejectionReason("");
      onNotify("Payment rejected.");
      await Promise.all([loadTenantSubscription(selectedTenantId), loadExpiring()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not reject payment.", true);
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {/* Expiring soon alerts */}
      <section style={adminCardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={17} color="#b45309" />
            <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
              Expiring Within 30 Days ({expiring.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void loadExpiring()}
            style={{
              height: 32,
              padding: "0 12px",
              borderRadius: 8,
              border: "1px solid #dce5e0",
              background: "#fff",
              color: "#2b3d33",
              fontSize: 12.5,
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>

        {expiring.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13.5, color: "#5c6f64" }}>
            No tenant subscriptions are expiring within the next 30 days.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={adminTableHeaderStyle}>
                  <th style={{ padding: "8px 10px" }}>Tenant</th>
                  <th style={{ padding: "8px 10px" }}>Plan</th>
                  <th style={{ padding: "8px 10px" }}>Monthly Fee</th>
                  <th style={{ padding: "8px 10px" }}>Expires</th>
                  <th style={{ padding: "8px 10px" }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {expiring.map((sub) => (
                  <tr key={sub.id} style={{ borderBottom: "1px solid #f1f5f3", fontSize: 13.5 }}>
                    <td style={{ padding: "10px", fontWeight: 600, color: "#16261e" }}>
                      {firmNameById.get(sub.tenant_id) ?? sub.tenant_id.slice(0, 8)}
                    </td>
                    <td style={{ padding: "10px", textTransform: "capitalize" }}>{sub.plan}</td>
                    <td style={{ padding: "10px" }}>{formatLKR(sub.monthly_price_lkr)}</td>
                    <td style={{ padding: "10px", color: "#b45309", fontWeight: 500 }}>
                      {formatDateShort(sub.current_period_end)}
                    </td>
                    <td style={{ padding: "10px" }}>
                      <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, ...getStatusPillStyle(sub.status) }}>
                        {sub.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Firm selector & current subscription summary */}
      <section style={adminCardStyle}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: 15.5, fontWeight: 650, color: "#16261e", margin: 0 }}>
              Manage Firm Subscription
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#5c6f64" }}>
              Assign a billing tier, record manual bank transfers, or suspend write access.
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <label htmlFor="sub-firm-select" style={{ fontSize: 13, fontWeight: 600, color: "#2b3d33" }}>
              Firm
            </label>
            <CustomSelect
              ariaLabel="Select firm"
              value={selectedTenantId}
              options={firms.map((f) => ({ value: f.id, label: `${f.name} (${f.domain})` }))}
              onChange={setSelectedTenantId}
              align="right"
              variant="toolbar"
            />
          </div>
        </div>

        {loadingSub ? (
          <p style={{ fontSize: 13.5, color: "#5c6f64", margin: 0 }}>Loading subscription details...</p>
        ) : currentSub ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 12,
              padding: 16,
              borderRadius: 12,
              background: "#f7faf8",
              border: "1px solid #e4ebe7",
              marginBottom: 20,
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: "#6b7d73" }}>Active Plan</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: "#16261e", textTransform: "capitalize", marginTop: 2 }}>
                {currentSub.plan}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "#6b7d73" }}>Monthly Rate</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: "#16261e", marginTop: 2 }}>
                {formatLKR(currentSub.monthly_price_lkr)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "#6b7d73" }}>Valid Until</div>
              <div style={{ fontSize: 15, fontWeight: 650, color: "#16261e", marginTop: 4 }}>
                {formatDateShort(currentSub.current_period_end)}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
              <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, ...getStatusPillStyle(currentSub.status) }}>
                {currentSub.status}{currentSub.read_only ? " · Read-Only" : ""}
              </span>
              <button
                type="button"
                onClick={() => void handleToggleSubStatus(currentSub.status === "active" ? "suspended" : "active")}
                style={{
                  height: 30,
                  padding: "0 10px",
                  borderRadius: 7,
                  border: "1px solid #dce5e0",
                  background: "#fff",
                  color: currentSub.status === "active" ? "#b91c1c" : "#07865e",
                  fontSize: 12,
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  cursor: "pointer",
                }}
              >
                {currentSub.status === "active" ? <ShieldAlert size={13} /> : <ShieldCheck size={13} />}
                {currentSub.status === "active" ? "Suspend billing" : "Restore active"}
              </button>
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: 14,
              borderRadius: 10,
              background: "#fffbeb",
              border: "1px solid #fde68a",
              color: "#92400e",
              fontSize: 13.5,
              marginBottom: 20,
            }}
          >
            This firm does not have an assigned subscription record yet. Assign a plan below to activate billing tracking.
          </div>
        )}

        {/* Two side-by-side forms: Assign Plan & Record Payment */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 18 }}>
          <form
            onSubmit={(e) => { void handleAssignPlan(e); }}
            style={{ padding: 16, borderRadius: 12, border: "1px solid #e4ebe7", display: "grid", gap: 12 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 650, fontSize: 14.5, color: "#16261e" }}>
              <CreditCard size={16} color="#07865e" /> Assign or Change Plan
            </div>
            <div style={{ display: "grid", gap: 5 }}>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Plan Tier</label>
              <CustomSelect
                ariaLabel="Plan Tier"
                value={plan}
                options={plans.map((p) => ({ value: p.id, label: `${p.label} — ${p.summary}` }))}
                onChange={(val) => {
                  const next = val as "starter" | "professional" | "business" | "enterprise";
                  setPlan(next);
                  const found = plans.find((p) => p.id === next);
                  if (found) setAmountLkr(found.price_lkr);
                }}
                variant="form"
              />
            </div>
            <div style={{ display: "grid", gap: 5 }}>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Billing Period (days)</label>
              <input
                type="number"
                min={1}
                max={365}
                value={periodDays}
                onChange={(e) => setPeriodDays(e.target.value)}
                style={adminInputStyle}
              />
            </div>
            <div style={{ display: "grid", gap: 5 }}>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Receipt Slip (PDF / PNG / JPG, optional)</label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                style={{ fontSize: 12.5, color: "#2b3d33" }}
              />
            </div>
            <button
              type="submit"
              disabled={savingPlan || !selectedTenantId}
              style={{
                height: 38,
                borderRadius: 9,
                border: 0,
                background: "#07865e",
                color: "#fff",
                fontSize: 13.5,
                fontWeight: 600,
                cursor: savingPlan ? "not-allowed" : "pointer",
                opacity: savingPlan ? 0.7 : 1,
              }}
            >
              {savingPlan ? "Saving plan..." : "Save plan"}
            </button>
          </form>

          <form
            onSubmit={(e) => { void handleRecordPayment(e); }}
            style={{ padding: 16, borderRadius: 12, border: "1px solid #e4ebe7", display: "grid", gap: 12 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 650, fontSize: 14.5, color: "#16261e" }}>
              <Plus size={16} color="#07865e" /> Record Manual Payment
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div style={{ display: "grid", gap: 5 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Amount (LKR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={amountLkr}
                  onChange={(e) => setAmountLkr(e.target.value)}
                  style={adminInputStyle}
                />
              </div>
              <div style={{ display: "grid", gap: 5 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Extend (Months)</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={periodMonths}
                  onChange={(e) => setPeriodMonths(e.target.value)}
                  style={adminInputStyle}
                />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div style={{ display: "grid", gap: 5 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Method</label>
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
              <div style={{ display: "grid", gap: 5 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Reference #</label>
                <input
                  type="text"
                  placeholder="e.g. BOC-2026-0091"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  style={adminInputStyle}
                />
              </div>
            </div>
            <div style={{ display: "grid", gap: 5 }}>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#2b3d33" }}>Receipt Slip (PDF / PNG / JPG, optional)</label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                style={{ fontSize: 12.5, color: "#2b3d33" }}
              />
            </div>
            <button
              type="submit"
              disabled={recordingPayment || !selectedTenantId}
              style={{
                height: 38,
                borderRadius: 9,
                border: "1px solid #07865e",
                background: "#eaf7f1",
                color: "#0b6e4f",
                fontSize: 13.5,
                fontWeight: 650,
                cursor: recordingPayment ? "not-allowed" : "pointer",
                opacity: recordingPayment ? 0.7 : 1,
              }}
            >
              {recordingPayment ? "Verifying payment..." : "Verify & extend subscription"}
            </button>
          </form>
        </div>
      </section>

      {/* Payment history */}
      <section style={adminCardStyle}>
        <h3 style={{ fontSize: 15, fontWeight: 650, color: "#16261e", margin: "0 0 12px" }}>
          Payment History ({payments.length})
        </h3>
        {payments.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13.5, color: "#5c6f64" }}>
            No manual subscription payments recorded for this firm yet.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={adminTableHeaderStyle}>
                  <th style={{ padding: "8px 10px" }}>Date</th>
                  <th style={{ padding: "8px 10px" }}>Reference</th>
                  <th style={{ padding: "8px 10px" }}>Method</th>
                  <th style={{ padding: "8px 10px" }}>Status</th>
                  <th style={{ padding: "8px 10px" }}>Amount</th>
                  <th style={{ padding: "8px 10px", textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => {
                  const pStatus = p.status ?? "verified";
                  return (
                    <tr key={p.id} style={{ borderBottom: "1px solid #f1f5f3", fontSize: 13.5 }}>
                      <td style={{ padding: "10px", color: "#5c6f64" }}>{formatDateTime(p.paid_at ?? p.created_at)}</td>
                      <td style={{ padding: "10px", fontFamily: "monospace", fontSize: 12.5 }}>
                        {p.reference_number}
                        {p.receipt_url && (
                          <a
                            href={`${appConfig.apiUrl}${p.receipt_url}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ display: "block", fontSize: 11.5, color: "#07865e", fontFamily: "sans-serif", marginTop: 2 }}
                          >
                            View receipt
                          </a>
                        )}
                      </td>
                      <td style={{ padding: "10px", textTransform: "capitalize" }}>{p.payment_method.replace(/_/g, " ")}</td>
                      <td style={{ padding: "10px" }}>
                        <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 600, textTransform: "capitalize", ...getStatusPillStyle(pStatus === "verified" ? "active" : pStatus) }}>
                          {pStatus}
                        </span>
                      </td>
                      <td style={{ padding: "10px", fontWeight: 600, color: "#0b6e4f" }}>{formatLKR(p.amount_lkr)}</td>
                      <td style={{ padding: "10px", textAlign: "right" }}>
                        {pStatus === "pending" ? (
                          rejectingId === p.id ? (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                              <input
                                type="text"
                                placeholder="Reason (e.g. amount mismatch)"
                                value={rejectionReason}
                                onChange={(e) => setRejectionReason(e.target.value)}
                                style={{ ...adminInputStyle, height: 30, fontSize: 12, width: 170 }}
                              />
                              <button
                                type="button"
                                onClick={() => void handleRejectPayment(p.id)}
                                style={{ padding: "4px 10px", borderRadius: 7, border: 0, background: "#b91c1c", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => { setRejectingId(null); setRejectionReason(""); }}
                                style={{ padding: "4px 8px", borderRadius: 7, border: "1px solid #dce5e0", background: "#fff", color: "#2b3d33", fontSize: 12, cursor: "pointer" }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div style={{ display: "inline-flex", gap: 6 }}>
                              <button
                                type="button"
                                onClick={() => void handleVerifyPayment(p.id)}
                                style={{ padding: "4px 10px", borderRadius: 7, border: 0, background: "#07865e", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                              >
                                Verify
                              </button>
                              <button
                                type="button"
                                onClick={() => { setRejectingId(p.id); setRejectionReason(""); }}
                                style={{ padding: "4px 10px", borderRadius: 7, border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                              >
                                Reject
                              </button>
                            </div>
                          )
                        ) : (
                          <span style={{ fontSize: 12, color: "#9aa8a0" }}>{p.rejection_reason || "—"}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
