"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  Check,
  CreditCard,
  ExternalLink,
  FileText,
  Plus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import {
  adminGetSubscription,
  adminInspectTenant,
  adminListSubscriptionPayments,
  adminListSubscriptions,
  adminRecordSubscriptionPayment,
  adminRejectSubscriptionPayment,
  adminUpdateSubscriptionStatus,
  adminUpsertSubscription,
  adminVerifySubscriptionPayment,
  listSubscriptionPlans,
  uploadSubscriptionReceipt,
  type AdminSubscriptionSummary,
  type SubscriptionItem,
  type SubscriptionPaymentItem,
  type SubscriptionPlanItem,
  type TenantInspectResponse,
} from "@/lib/api/client";
import { adminUpdateFirmQuotas } from "@/lib/api/admin";
import { appConfig } from "@/lib/config";
import { CustomSelect } from "../ui/custom-select";
import { Button, Card, Input, StatusBadge } from "../ui/primitives";
import { formatDateShort, formatDateTime, formatLKR, PLAN_CATALOG } from "./admin-types";

interface AdminSubscriptionDetailPanelProps {
  tenantId: string;
  accessToken: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AdminSubscriptionDetailPanel({
  tenantId,
  accessToken,
  onNotify,
}: AdminSubscriptionDetailPanelProps) {
  const [firmSummary, setFirmSummary] = useState<AdminSubscriptionSummary | null>(null);
  const [currentSub, setCurrentSub] = useState<SubscriptionItem | null>(null);
  const [payments, setPayments] = useState<SubscriptionPaymentItem[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>(
    PLAN_CATALOG.map((p) => ({
      id: p.id,
      label: p.label,
      price_lkr: p.priceLKR,
      summary: p.summary,
    }))
  );
  const [loading, setLoading] = useState(true);

  // Plan assignment state
  const [plan, setPlan] = useState("standard");
  const [periodDays, setPeriodDays] = useState("30");
  const [savingPlan, setSavingPlan] = useState(false);

  // Quota overrides state
  const [inspectData, setInspectData] = useState<TenantInspectResponse | null>(null);
  const [maxBusinesses, setMaxBusinesses] = useState("");
  const [maxBranches, setMaxBranches] = useState("");
  const [maxUsers, setMaxUsers] = useState("");
  const [savingQuotas, setSavingQuotas] = useState(false);

  // Record payment state
  const [amountLkr, setAmountLkr] = useState("3000");
  const [paymentMethod, setPaymentMethod] = useState("bank_transfer");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [periodMonths, setPeriodMonths] = useState("1");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [recordingPayment, setRecordingPayment] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Verify / Reject / Suspend states
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [listRes, planRes, subRes, payRes, inspectRes] = await Promise.all([
        adminListSubscriptions(accessToken),
        listSubscriptionPlans(accessToken),
        adminGetSubscription(accessToken, tenantId).catch(() => null),
        adminListSubscriptionPayments(accessToken, tenantId).catch(() => ({ payments: [] })),
        adminInspectTenant(accessToken, tenantId).catch(() => null),
      ]);

      setInspectData(inspectRes);
      if (inspectRes?.node) {
        setMaxBusinesses(
          inspectRes.node.max_businesses != null ? String(inspectRes.node.max_businesses) : ""
        );
        setMaxBranches(
          inspectRes.node.max_branches != null ? String(inspectRes.node.max_branches) : ""
        );
        setMaxUsers(
          inspectRes.node.max_users != null ? String(inspectRes.node.max_users) : ""
        );
      }

      const found = (listRes.subscriptions ?? []).find((s) => s.tenant_id === tenantId) ?? null;
      setFirmSummary(found);

      const activePlans = planRes.plans && planRes.plans.length > 0 ? planRes.plans : plans;
      if (planRes.plans && planRes.plans.length > 0) {
        setPlans(planRes.plans);
      }

      setCurrentSub(subRes ?? null);
      if (subRes) {
        setPlan(subRes.plan);
        setAmountLkr(subRes.monthly_price_lkr);
      } else {
        setPlan(activePlans[0]?.id ?? "standard");
        setAmountLkr(activePlans[0]?.price_lkr ?? "3000");
      }

      setPayments(payRes.payments ?? []);
    } catch {
      onNotify("Could not load subscription details.", true);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, tenantId, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const pendingCount = useMemo(
    () => payments.filter((p) => p.status === "pending").length,
    [payments]
  );

  const selectedPlanObj = useMemo(
    () => plans.find((p) => p.id === plan) ?? null,
    [plans, plan]
  );

  async function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    setSavingPlan(true);
    try {
      await adminUpsertSubscription(accessToken, {
        tenant_id: tenantId,
        plan,
        status: "active",
        monthly_price_lkr: selectedPlanObj?.price_lkr,
        period_days: Math.max(1, Number(periodDays) || 30),
      });
      onNotify(
        `Updated ${firmSummary?.firm_name ?? "firm"} to ${selectedPlanObj?.label ?? plan}.`
      );
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save plan.", true);
    } finally {
      setSavingPlan(false);
    }
  }

  async function handleSaveQuotas(e: FormEvent) {
    e.preventDefault();
    setSavingQuotas(true);
    try {
      const parseLimit = (val: string) => {
        const trimmed = val.trim();
        if (!trimmed) return null;
        const num = Number(trimmed);
        return Number.isFinite(num) && num >= 1 ? Math.floor(num) : null;
      };
      await adminUpdateFirmQuotas(accessToken, tenantId, {
        maxBusinesses: parseLimit(maxBusinesses),
        maxBranches: parseLimit(maxBranches),
        maxUsers: parseLimit(maxUsers),
      });
      onNotify(`Updated quota limits for ${firmSummary?.firm_name ?? "firm"}.`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update quota limits.", true);
    } finally {
      setSavingQuotas(false);
    }
  }

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    setRecordingPayment(true);
    try {
      let receiptUrl = "";
      if (receiptFile) {
        const up = await uploadSubscriptionReceipt(accessToken, receiptFile);
        receiptUrl = up.receipt_url;
      }
      await adminRecordSubscriptionPayment(accessToken, {
        tenant_id: tenantId,
        amount_lkr: amountLkr.trim(),
        payment_method: paymentMethod,
        reference_number: referenceNumber.trim() || `MANUAL-${Date.now()}`,
        receipt_url: receiptUrl || undefined,
        period_months: Math.max(1, Number(periodMonths) || 1),
      });
      onNotify("Payment recorded and awaiting verification.");
      setReferenceNumber("");
      setReceiptFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to record payment.", true);
    } finally {
      setRecordingPayment(false);
    }
  }

  async function handleVerify(paymentId: string) {
    setBusyPaymentId(paymentId);
    try {
      await adminVerifySubscriptionPayment(accessToken, paymentId, tenantId);
      onNotify("Payment verified and subscription extended.");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to verify payment.", true);
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleReject(paymentId: string) {
    if (!rejectionReason.trim()) {
      onNotify("Enter a rejection reason first.", true);
      return;
    }
    setBusyPaymentId(paymentId);
    try {
      await adminRejectSubscriptionPayment(accessToken, paymentId, tenantId, rejectionReason.trim());
      onNotify("Payment rejected.");
      setRejectingId(null);
      setRejectionReason("");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to reject payment.", true);
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleToggleSuspend() {
    if (!currentSub) return;
    const nextStatus = currentSub.status === "suspended" ? "active" : "suspended";
    setUpdatingStatus(true);
    try {
      await adminUpdateSubscriptionStatus(accessToken, tenantId, nextStatus);
      setConfirmSuspend(false);
      onNotify(
        nextStatus === "suspended"
          ? `${firmSummary?.firm_name ?? "Firm"} suspended (read-only mode).`
          : `${firmSummary?.firm_name ?? "Firm"} reactivated.`
      );
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update subscription status.", true);
    } finally {
      setUpdatingStatus(false);
    }
  }

  const firmName = firmSummary?.firm_name ?? "Firm Billing";
  const firmDomain = firmSummary?.domain ?? "";
  const isSuspended = currentSub?.status === "suspended";

  return (
    <div className="space-y-5">
      {/* Breadcrumb Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex items-center gap-2 text-xs text-[#6b7d73]">
          <Link
            href="/admin/subscriptions"
            className="inline-flex items-center gap-1.5 font-semibold text-[#53645b] no-underline transition-colors hover:text-[#07865e]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Subscriptions
          </Link>
          <span>/</span>
          <span className="font-semibold text-[#16261e]">{firmName}</span>
        </nav>

        <Link
          href={`/admin/firms/inspect?id=${tenantId}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce6e0] bg-white px-3 py-1.5 text-xs font-semibold text-[#16261e] no-underline transition-colors hover:border-[#07865e] hover:text-[#07865e]"
        >
          Inspect Firm Hierarchy
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0 text-2xl font-bold tracking-[-0.025em] text-[#16261e]">
              {firmName}
            </h1>
            <StatusBadge status={currentSub?.status ?? firmSummary?.status ?? "unassigned"} />
          </div>
          <p className="mt-1 text-xs text-[#6b7d73]">
            {firmDomain ? (
              <>
                Domain <code className="rounded bg-[#eff4f1] px-1.5 py-0.5 font-mono text-[#16261e]">{firmDomain}</code> ·{" "}
              </>
            ) : null}
            Manage plan tier, manual LKR bank transfer slips, and write-access status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void loadAll()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>

          {currentSub && !confirmSuspend && (
            <Button
              size="sm"
              variant={isSuspended ? "primary" : "danger"}
              disabled={updatingStatus}
              onClick={() => {
                if (isSuspended) void handleToggleSuspend();
                else setConfirmSuspend(true);
              }}
            >
              {isSuspended ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Reactivate Firm
                </>
              ) : (
                <>
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Suspend Access
                </>
              )}
            </Button>
          )}

          {confirmSuspend && (
            <div className="flex items-center gap-2 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3 py-1.5">
              <span className="text-xs font-semibold text-[#991b1b]">
                Suspend write access?
              </span>
              <Button
                size="sm"
                variant="danger"
                disabled={updatingStatus}
                onClick={() => void handleToggleSuspend()}
              >
                Confirm
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setConfirmSuspend(false)}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Active Plan</span>
            <CreditCard className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-xl font-bold capitalize text-[#16261e]">
            {loading ? "…" : (currentSub?.plan ?? "Unassigned")}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">
            {isSuspended ? "Read-only mode active" : "Full workspace access"}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Monthly Rate</span>
            <Receipt className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-xl font-bold tabular-nums text-[#16261e]">
            {loading ? "…" : currentSub ? formatLKR(currentSub.monthly_price_lkr) : "—"}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">LKR billing rate</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Valid Until</span>
            <CalendarClock className="h-4 w-4 text-[#07865e]" />
          </div>
          <div className="mt-2 text-xl font-bold tabular-nums text-[#16261e]">
            {loading
              ? "…"
              : currentSub?.current_period_end
                ? formatDateShort(currentSub.current_period_end)
                : "—"}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">Current billing period end</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6b7d73]">
            <span>Pending Receipts</span>
            <FileText
              className={`h-4 w-4 ${pendingCount > 0 ? "text-[#d97706]" : "text-[#07865e]"}`}
            />
          </div>
          <div
            className={`mt-2 text-xl font-bold tabular-nums ${
              pendingCount > 0 ? "text-[#b45309]" : "text-[#16261e]"
            }`}
          >
            {loading ? "…" : pendingCount}
          </div>
          <div className="mt-1 text-[11px] text-[#829089]">
            {pendingCount > 0 ? "Awaiting verification below" : "All payments reconciled"}
          </div>
        </Card>
      </div>

      {/* 2-Column Billing Action Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Assign / Change Plan */}
        <Card className="p-5">
          <div className="mb-4 flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-[#07865e]" />
            <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
              Assign or Change Plan
            </h2>
          </div>

          <form onSubmit={(e) => void handleSavePlan(e)} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                Plan Tier
              </label>
              <CustomSelect
                value={plan}
                onChange={(nextId) => {
                  setPlan(nextId);
                  const matched = plans.find((p) => p.id === nextId);
                  if (matched?.price_lkr) setAmountLkr(matched.price_lkr);
                }}
                options={plans.map((p) => ({
                  value: p.id,
                  label: `${p.label} — ${formatLKR(p.price_lkr)}/mo`,
                }))}
              />
              {selectedPlanObj?.summary && (
                <p className="mt-1.5 text-[11.5px] text-[#6b7d73]">{selectedPlanObj.summary}</p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                Billing Period (days)
              </label>
              <Input
                type="number"
                min={1}
                max={3650}
                value={periodDays}
                onChange={(e) => setPeriodDays(e.target.value)}
                required
              />
              <p className="mt-1 text-[11px] text-[#829089]">
                Standard monthly cycle is 30 days (annual: 365 days).
              </p>
            </div>

            <div className="pt-2">
              <Button
                type="submit"
                variant="primary"
                disabled={savingPlan}
                className="w-full"
              >
                {savingPlan ? "Saving plan..." : "Save Plan"}
              </Button>
            </div>
          </form>
        </Card>

        {/* Record Manual Payment */}
        <Card className="p-5">
          <div className="mb-4 flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#07865e]" />
            <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
              Record Manual Payment
            </h2>
          </div>

          <form onSubmit={(e) => void handleRecordPayment(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                  Amount (LKR)
                </label>
                <Input
                  type="number"
                  min={1}
                  step="0.01"
                  value={amountLkr}
                  onChange={(e) => setAmountLkr(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                  Months Covered
                </label>
                <Input
                  type="number"
                  min={1}
                  max={60}
                  value={periodMonths}
                  onChange={(e) => setPeriodMonths(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                  Payment Method
                </label>
                <CustomSelect
                  value={paymentMethod}
                  onChange={setPaymentMethod}
                  options={[
                    { value: "bank_transfer", label: "Bank transfer" },
                    { value: "cash", label: "Cash" },
                    { value: "cheque", label: "Cheque" },
                    { value: "card", label: "Card" },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                  Reference #
                </label>
                <Input
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="e.g. BOC-2026-0091"
                />
              </div>
            </div>

            {/* Styled Receipt Dropzone */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                Receipt Slip (PDF, PNG, JPG — optional)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              {receiptFile ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#cde8db] bg-[#effaf4] px-3.5 py-2.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2 text-[#056b4b]">
                    <FileText className="h-4 w-4 shrink-0" />
                    <span className="truncate font-semibold">{receiptFile.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="cursor-pointer border-0 bg-transparent p-1 text-[#53645b] hover:text-[#16261e]"
                    aria-label="Remove file"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#cfdcd5] bg-[#f8fbf9] px-4 py-3 text-xs font-medium text-[#53645b] transition-colors hover:border-[#07865e] hover:bg-[#effaf4] hover:text-[#056b4b]"
                >
                  <Upload className="h-4 w-4" />
                  <span>Click to attach bank transfer slip</span>
                </button>
              )}
            </div>

            <Button
              type="submit"
              variant="primary"
              disabled={recordingPayment}
              className="w-full"
            >
              {recordingPayment ? "Recording payment..." : "Record Payment"}
            </Button>
          </form>
        </Card>
      </div>

      {/* Contract & Plan Quota Overrides */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#07865e]" />
              <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                Contract &amp; Plan Quota Limits
              </h2>
              {(inspectData?.node.max_businesses != null ||
                inspectData?.node.max_branches != null ||
                inspectData?.node.max_users != null) && (
                <span className="rounded-full border border-[#cde8db] bg-[#effaf4] px-2.5 py-0.5 text-[11px] font-semibold text-[#056b4b]">
                  Custom limits active
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#6b7d73]">
              Enforce negotiated maximum businesses, branches, and staff users for this firm. Leave any field blank for unlimited.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { label: "Starter (1 / 1 / 5)", biz: "1", br: "1", usr: "5" },
              { label: "Growth (3 / 10 / 25)", biz: "3", br: "10", usr: "25" },
              { label: "Enterprise (Unlimited)", biz: "", br: "", usr: "" },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setMaxBusinesses(preset.biz);
                  setMaxBranches(preset.br);
                  setMaxUsers(preset.usr);
                }}
                className="cursor-pointer rounded-lg border border-[#dce6e0] bg-[#f8fbf9] px-2.5 py-1 text-[11px] font-semibold text-[#2b3d33] transition-colors hover:border-[#07865e] hover:bg-[#effaf4] hover:text-[#056b4b]"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Live Usage Summary */}
        {inspectData && (() => {
          const usedBiz = inspectData.children.length;
          const usedBr = inspectData.children.reduce((sum, c) => sum + (c.child_count || 0), 0);
          const usedUsr = inspectData.kpis.total_users;
          const rows = [
            { label: "Businesses", used: usedBiz, max: inspectData.node.max_businesses ?? null },
            { label: "Branches", used: usedBr, max: inspectData.node.max_branches ?? null },
            { label: "Users", used: usedUsr, max: inspectData.node.max_users ?? null },
          ];
          return (
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {rows.map((r) => {
                const pct = r.max ? Math.min(100, Math.round((r.used / r.max) * 100)) : 0;
                const over = r.max != null && r.used >= r.max;
                return (
                  <div
                    key={r.label}
                    className="rounded-xl border border-[#e4ece7] bg-[#f8fbf9] px-3.5 py-3"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#53645b]">{r.label}</span>
                      <span className={`font-bold tabular-nums ${over ? "text-[#b45309]" : "text-[#16261e]"}`}>
                        {r.used} / {r.max != null ? r.max : "Unlimited"}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e4ece7]">
                      <div
                        className={`h-full rounded-full transition-all ${over ? "bg-[#d97706]" : "bg-[#07865e]"}`}
                        style={{ width: r.max ? `${pct}%` : "0%" }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}

        <form onSubmit={(e) => void handleSaveQuotas(e)} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
              Max businesses
            </label>
            <Input
              type="number"
              min={1}
              placeholder="Unlimited"
              value={maxBusinesses}
              onChange={(e) => setMaxBusinesses(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
              Max branches
            </label>
            <Input
              type="number"
              min={1}
              placeholder="Unlimited"
              value={maxBranches}
              onChange={(e) => setMaxBranches(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
              Max users
            </label>
            <Input
              type="number"
              min={1}
              placeholder="Unlimited"
              value={maxUsers}
              onChange={(e) => setMaxUsers(e.target.value)}
            />
          </div>
          <div>
            <Button type="submit" variant="primary" disabled={savingQuotas} className="w-full">
              {savingQuotas ? "Saving..." : "Save Quotas"}
            </Button>
          </div>
        </form>
      </Card>

      {/* Full-Width Payment History */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
              Payment History ({payments.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#6b7d73]">
              Verify bank slips to automatically extend the firm&apos;s subscription period.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2">
            <div className="h-12 animate-pulse rounded-xl bg-[#eff4f1]" />
            <div className="h-12 animate-pulse rounded-xl bg-[#eff4f1]" />
          </div>
        ) : payments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#dce6e0] py-10 text-center text-xs text-[#6b7d73]">
            No payments recorded for this firm yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e8efeb] text-[11px] font-semibold uppercase tracking-wider text-[#6b7d73]">
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 pr-4">Reference</th>
                  <th className="py-2.5 pr-4">Method</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Receipt</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f3]">
                {payments.map((p) => {
                  const isPending = p.status === "pending";
                  const isBusy = busyPaymentId === p.id;
                  const receiptHref = p.receipt_url
                    ? p.receipt_url.startsWith("http")
                      ? p.receipt_url
                      : `${appConfig.apiUrl}${p.receipt_url}`
                    : null;

                  return (
                    <tr key={p.id} className="hover:bg-[#f9fbfa]">
                      <td className="py-3 pr-4 whitespace-nowrap tabular-nums text-[#53645b]">
                        {formatDateTime(p.created_at)}
                      </td>
                      <td className="py-3 pr-4">
                        <code className="font-mono font-semibold text-[#16261e]">
                          {p.reference_number || "—"}
                        </code>
                        {p.rejection_reason && (
                          <div className="mt-0.5 text-[11px] text-[#b91c1c]">
                            Reason: {p.rejection_reason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 capitalize text-[#53645b]">
                        {p.payment_method.replace(/_/g, " ")}
                      </td>
                      <td className="py-3 pr-4 font-semibold tabular-nums text-[#16261e]">
                        {formatLKR(p.amount_lkr)}
                      </td>
                      <td className="py-3 pr-4">
                        {receiptHref ? (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await fetch(receiptHref, {
                                  headers: {
                                    Authorization: `Bearer ${accessToken}`,
                                    "X-Auth-Scope": "admin",
                                  },
                                  credentials: "include",
                                });
                                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                                const blob = await res.blob();
                                const url = URL.createObjectURL(blob);
                                window.open(url, "_blank", "noopener,noreferrer");
                                setTimeout(() => URL.revokeObjectURL(url), 60_000);
                              } catch {
                                onNotify("Could not load payment receipt.", true);
                              }
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-[#07865e] hover:underline"
                          >
                            View slip
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        ) : (
                          <span className="text-[#829089]">None</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={p.status ?? "pending"} />
                      </td>
                      <td className="py-3 text-right">
                        {isPending ? (
                          rejectingId === p.id ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <Input
                                value={rejectionReason}
                                onChange={(e) => setRejectionReason(e.target.value)}
                                placeholder="Rejection reason..."
                                className="h-8 max-w-[180px] text-xs"
                              />
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={isBusy}
                                onClick={() => void handleReject(p.id)}
                              >
                                Reject
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setRejectingId(null);
                                  setRejectionReason("");
                                }}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={isBusy}
                                onClick={() => void handleVerify(p.id)}
                              >
                                <Check className="h-3.5 w-3.5" />
                                Verify
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={isBusy}
                                onClick={() => setRejectingId(p.id)}
                              >
                                Reject
                              </Button>
                            </div>
                          )
                        ) : (
                          <span className="text-[11px] text-[#829089]">Completed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
