"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "lucide-react";
import {
  adminUpsertSubscriptionPlan,
  listSubscriptionPlans,
} from "@/lib/api/admin";
import type { SubscriptionPlanItem } from "@/lib/api/types";
import { CustomSelect } from "../ui/custom-select";
import { Button, Input, StatusBadge } from "../ui/primitives";
import { formatLKR } from "./admin-types";

interface PlanCatalogModalProps {
  open: boolean;
  accessToken: string;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PlanCatalogModal({
  open,
  accessToken,
  onClose,
  onSaved,
  onNotify,
}: PlanCatalogModalProps) {
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [planId, setPlanId] = useState("");
  const [label, setLabel] = useState("");
  const [priceLkr, setPriceLkr] = useState("3000");
  const [billingModel, setBillingModel] = useState<"per_branch" | "flat" | "custom">("per_branch");
  const [summary, setSummary] = useState("");
  const [isActive, setIsActive] = useState(true);

  async function loadAllPlans() {
    setLoading(true);
    try {
      const res = await listSubscriptionPlans(accessToken, true);
      setPlans(res.plans ?? []);
    } catch {
      onNotify("Could not load subscription plans.", true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    void loadAllPlans();
  }, [open, accessToken]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  function selectPlanForEdit(p: SubscriptionPlanItem) {
    setPlanId(p.id);
    setLabel(p.label);
    setPriceLkr(p.price_lkr);
    setBillingModel(
      p.billing_model === "flat" || p.billing_model === "custom" ? p.billing_model : "per_branch"
    );
    setSummary(p.summary);
    setIsActive(p.is_active !== false);
  }

  function resetForm() {
    setPlanId("");
    setLabel("");
    setPriceLkr("3000");
    setBillingModel("per_branch");
    setSummary("");
    setIsActive(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanId = planId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_");
    if (!cleanId || !label.trim()) {
      onNotify("Plan ID and label are required.", true);
      return;
    }
    setSaving(true);
    try {
      await adminUpsertSubscriptionPlan(accessToken, {
        id: cleanId,
        label: label.trim(),
        price_lkr: priceLkr.trim() || "0",
        billing_model: billingModel,
        summary: summary.trim() || `LKR ${priceLkr} / ${billingModel === "per_branch" ? "branch / mo" : "mo"}`,
        is_active: isActive,
        sort_order: plans.length + 1,
      });
      onNotify(`Saved plan "${label.trim()}".`);
      await loadAllPlans();
      onSaved();
      resetForm();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save plan.", true);
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="modal" style={{ width: "min(100%, 640px)", maxHeight: "88vh", overflowY: "auto" }} role="dialog" aria-modal="true" aria-label="Manage Subscription Plans">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#16261e]">
              Manage Subscription Plans
            </h2>
            <p className="mt-0.5 text-xs text-[#6b7d73]">
              Configure LKR pricing tiers stored in PostgreSQL (standard rate: LKR 3,000 / branch / mo).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="grid h-8 w-8 place-items-center rounded-lg border border-[#e4ebe7] bg-white text-[#5c6f64] hover:bg-[#f5f8f6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Existing plans list */}
        <div className="mb-5 space-y-2">
          {loading ? (
            <div className="h-14 animate-pulse rounded-xl bg-[#eff4f1]" />
          ) : (
            plans.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e8efeb] bg-[#fbfcfb] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[#16261e]">{p.label}</span>
                    <code className="rounded bg-[#eef3f0] px-1.5 py-0.5 text-[11px] text-[#5c6f64]">{p.id}</code>
                    <StatusBadge status={p.is_active === false ? "inactive" : "active"} />
                  </div>
                  <p className="mt-0.5 text-xs text-[#6b7d73]">
                    {formatLKR(p.price_lkr)} · {p.summary}
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => selectPlanForEdit(p)}>
                  Edit
                </Button>
              </div>
            ))
          )}
        </div>

        {/* Create / Edit form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 rounded-xl border border-[#e8efeb] bg-[#f8fbf9] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold tracking-[0.04em] text-[#5c6f64] uppercase">
              {planId ? `Editing "${planId}"` : "Add New Plan"}
            </span>
            {planId && (
              <button type="button" onClick={resetForm} className="text-xs font-medium text-[#07865e] hover:underline">
                + New plan instead
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Plan ID</label>
              <Input
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
                placeholder="e.g. standard_annual"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Display Label</label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Standard (Per Branch)"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Price (LKR)</label>
              <Input
                type="number"
                min="0"
                step="1"
                value={priceLkr}
                onChange={(e) => setPriceLkr(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Billing Model</label>
              <CustomSelect
                ariaLabel="Billing model"
                value={billingModel}
                options={[
                  { value: "per_branch", label: "Per branch / month" },
                  { value: "flat", label: "Flat monthly" },
                  { value: "custom", label: "Custom pricing" },
                ]}
                onChange={(v) => setBillingModel(v as "per_branch" | "flat" | "custom")}
                variant="form"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#2b3d33]">Summary</label>
            <Input
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="e.g. LKR 3,000 / branch / mo"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-[#2b3d33]">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[#07865e]"
            />
            Active (visible when assigning plans to firms)
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              <Plus className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Plan"}
            </Button>
          </div>
        </form>
      </section>
    </div>,
    document.body
  );
}
