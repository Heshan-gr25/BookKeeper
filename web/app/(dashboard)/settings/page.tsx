"use client";

import Link from "next/link";
import { PDFFolderSettings } from "@/components/branch/pdf-folder-settings";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  Save,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  getGovernancePolicy,
  getNextDocumentNumber,
  getWorkspaceLogo,
  getWorkspaceSettings,
  updateWorkspaceSettings,
  uploadWorkspaceLogo,
  upsertGovernancePolicy,
  type WorkspaceSettingsPayload,
} from "@/lib/api/workspace";
import { Button, Card, Input } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";

type SettingsTab = "profile" | "invoicing" | "controls" | "operations";

const MONTHS = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April (Sri Lanka standard)" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

const EMPTY_SETTINGS: WorkspaceSettingsPayload = {
  tenant_name: "",
  short_code: "",
  legal_name: "",
  tax_id: "",
  email: "",
  phone: "",
  address: "",
  city: "",
  country: "Sri Lanka",
  base_currency: "LKR",
  fiscal_year_start_month: 4,
  default_payment_terms_days: 14,
  invoice_footer_note: "Thank you for your business.",
  bank_payment_instructions: "",
  show_tax_id_on_invoices: true,
  daily_close_reminder_time: "18:00",
  low_cash_alert_threshold_lkr: "25000.00",
  require_receipt_for_expenses: true,
};

export default function WorkspaceSettingsPage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const notify = (msg: string, isError?: boolean) => {
    setToast({ msg, isError });
    window.setTimeout(() => setToast(null), 4000);
  };

  const [tab, setTab] = useState<SettingsTab>("profile");
  const [form, setForm] = useState<WorkspaceSettingsPayload>(EMPTY_SETTINGS);
  const [logoPreviewURL, setLogoPreviewURL] = useState<string | null>(null);

  // Financial Controls (Governance Policy) state
  const [mandatoryThreshold, setMandatoryThreshold] = useState("1000000.00");
  const [outgoingThreshold, setOutgoingThreshold] = useState("100000.00");
  const [pettyCashCap, setPettyCashCap] = useState("10000.00");
  const [cashCloseTolerance, setCashCloseTolerance] = useState("500.00");
  const [periodLockDate, setPeriodLockDate] = useState("");
  const [requireChequeApproval, setRequireChequeApproval] = useState(true);
  const [requireOutgoingApproval, setRequireOutgoingApproval] = useState(true);
  const [enforceCreditLimit, setEnforceCreditLimit] = useState(true);

  const tenantType = tenant?.type ?? "branch";
  const scopeTitle =
    tenantType === "firm"
      ? "Firm settings"
      : tenantType === "business"
        ? "Business settings"
        : "Branch settings";
  const scopeEyebrow =
    tenantType === "firm"
      ? "FIRM WORKSPACE"
      : tenantType === "business"
        ? "BUSINESS WORKSPACE"
        : "BRANCH WORKSPACE";

  const canEditSettings =
    user?.role === "branch_admin" ||
    user?.role === "business_owner" ||
    user?.role === "firm_admin" ||
    user?.role === "product_owner";

  const canEditPolicyDirectly =
    user?.role === "firm_admin" ||
    user?.role === "business_owner" ||
    user?.role === "product_owner";

  const settingsQuery = useQuery({
    queryKey: ["workspace-settings", tenant?.id],
    queryFn: () => getWorkspaceSettings(accessToken!),
    enabled: Boolean(accessToken),
  });

  const logoQuery = useQuery({
    queryKey: ["workspace-logo", tenant?.id],
    queryFn: () => getWorkspaceLogo(accessToken!),
    enabled: Boolean(accessToken && canEditSettings),
  });

  const policyQuery = useQuery({
    queryKey: ["governance-policy", tenant?.id],
    queryFn: () => getGovernancePolicy(accessToken!),
    enabled: Boolean(accessToken && canEditSettings),
  });

  const nextInvoiceQuery = useQuery({
    queryKey: ["next-seq", "invoice", tenant?.id],
    queryFn: () => getNextDocumentNumber(accessToken!, "invoice"),
    enabled: Boolean(accessToken && tenantType === "branch"),
  });

  const nextCustomerQuery = useQuery({
    queryKey: ["next-seq", "customer", tenant?.id],
    queryFn: () => getNextDocumentNumber(accessToken!, "customer"),
    enabled: Boolean(accessToken && tenantType === "branch"),
  });

  const nextSupplierQuery = useQuery({
    queryKey: ["next-seq", "supplier", tenant?.id],
    queryFn: () => getNextDocumentNumber(accessToken!, "supplier"),
    enabled: Boolean(accessToken && tenantType === "branch"),
  });

  useEffect(() => {
    if (settingsQuery.data?.settings) {
      setForm(settingsQuery.data.settings);
    }
  }, [settingsQuery.data]);

  useEffect(() => {
    const logo = logoQuery.data;
    if (!logo || logo.size === 0) {
      setLogoPreviewURL(null);
      return;
    }

    const previewURL = URL.createObjectURL(logo);
    setLogoPreviewURL(previewURL);
    return () => URL.revokeObjectURL(previewURL);
  }, [logoQuery.data]);

  const uploadLogoMutation = useMutation({
    mutationFn: (file: File) => uploadWorkspaceLogo(accessToken!, file),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["workspace-logo", tenant?.id] });
      notify("Organization logo updated.");
    },
    onError: (err) => {
      notify(err instanceof Error ? err.message : "Failed to upload organization logo.", true);
    },
  });

  useEffect(() => {
    const p = policyQuery.data;
    if (p) {
      setMandatoryThreshold(p.approval_threshold_lkr ?? "1000000.00");
      setOutgoingThreshold(p.outgoing_threshold_lkr ?? "100000.00");
      setPettyCashCap(p.petty_cash_voucher_cap_lkr ?? "10000.00");
      setCashCloseTolerance(p.cash_variance_tolerance_lkr ?? "500.00");
      setPeriodLockDate(p.period_lock_date ? p.period_lock_date.slice(0, 10) : "");
      setRequireChequeApproval(Boolean(p.require_cheque_approval));
      setRequireOutgoingApproval(Boolean(p.require_outgoing_approval));
      setEnforceCreditLimit(Boolean(p.enforce_credit_limit));
    }
  }, [policyQuery.data]);

  const saveSettingsMutation = useMutation({
    mutationFn: (payload: WorkspaceSettingsPayload) =>
      updateWorkspaceSettings(accessToken!, payload),
    onSuccess: (res) => {
      setForm(res.settings);
      void queryClient.invalidateQueries({ queryKey: ["workspace-settings"] });
      notify(`${scopeTitle} saved successfully.`);
    },
    onError: (err) => {
      notify(err instanceof Error ? err.message : "Failed to save settings.", true);
    },
  });

  const savePolicyMutation = useMutation({
    mutationFn: () =>
      upsertGovernancePolicy(accessToken!, {
        tenant_id: policyQuery.data?.tenant_id ?? tenant?.id ?? "",
        effective_source: policyQuery.data?.effective_source ?? "default",
        approval_threshold_lkr: mandatoryThreshold.trim() || "1000000.00",
        outgoing_threshold_lkr: outgoingThreshold.trim() || "100000.00",
        petty_cash_voucher_cap_lkr: pettyCashCap.trim() || "10000.00",
        cash_variance_tolerance_lkr: cashCloseTolerance.trim() || "500.00",
        period_lock_date: periodLockDate.trim() || "",
        require_cheque_approval: requireChequeApproval,
        require_outgoing_approval: requireOutgoingApproval,
        enforce_credit_limit: enforceCreditLimit,
        business_can_approve_limit_changes:
          policyQuery.data?.business_can_approve_limit_changes ?? true,
        max_discount_percent: policyQuery.data?.max_discount_percent ?? "10.00",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["governance-policy"] });
      notify("Financial controls & approval thresholds saved.");
    },
    onError: (err) => {
      notify(err instanceof Error ? err.message : "Failed to save financial controls.", true);
    },
  });

  function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!canEditSettings) return;
    saveSettingsMutation.mutate(form);
  }

  function handleLogoSelection(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) uploadLogoMutation.mutate(file);
  }

  function handleSavePolicy(e: FormEvent) {
    e.preventDefault();
    if (!canEditPolicyDirectly) return;
    savePolicyMutation.mutate();
  }

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: "profile", label: "General & Profile" },
    { id: "invoicing", label: "Invoicing & Documents" },
    { id: "controls", label: "Financial Controls" },
    { id: "operations", label: "Operations & Governance" },
  ];

  return (
    <div className="space-y-6">
      <PDFFolderSettings />
      {toast && (
        <div
          className={`fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            toast.isError
              ? "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]"
              : "border-[#cde8db] bg-[#effaf4] text-[#056b4b]"
          }`}
        >
          {toast.msg}
        </div>
      )}
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#07865e]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#07865e]" />
            {scopeEyebrow}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-[-0.025em] text-[#16261e]">
            {scopeTitle}
          </h1>
          <p className="mt-1 text-xs text-[#6b7d73]">
            Configure {tenant?.name ?? "workspace"} identity, document preferences, financial thresholds, and operational defaults.
          </p>
        </div>

        {(tab === "profile" || tab === "invoicing" || tab === "operations") && canEditSettings && (
          <Button
            variant="primary"
            disabled={saveSettingsMutation.isPending || settingsQuery.isLoading}
            onClick={() => saveSettingsMutation.mutate(form)}
          >
            <Save className="h-3.5 w-3.5" />
            {saveSettingsMutation.isPending ? "Saving..." : "Save changes"}
          </Button>
        )}
      </div>

      {/* Unified Solid Emerald Pill Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#e4ece7] bg-white p-1.5">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? "bg-[#07865e] text-white shadow-xs"
                  : "bg-transparent text-[#53645b] hover:bg-[#f2f7f4] hover:text-[#16261e]"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {settingsQuery.isLoading ? (
        <div className="space-y-4">
          <div className="h-44 animate-pulse rounded-2xl bg-[#eff4f1]" />
          <div className="h-44 animate-pulse rounded-2xl bg-[#eff4f1]" />
        </div>
      ) : (
        <>
          {/* TAB 1: GENERAL & PROFILE */}
          {tab === "profile" && (
            <form onSubmit={handleSaveSettings} className="space-y-5">
              <Card className="p-6">
                <div className="mb-4 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#07865e]" />
                  <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                    Organization Identity
                  </h2>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Display Name
                    </label>
                    <Input
                      value={form.tenant_name}
                      onChange={(e) => setForm({ ...form, tenant_name: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="e.g. Colombo Main Branch"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Short Code (Document Prefix)
                    </label>
                    <Input
                      value={form.short_code}
                      onChange={(e) =>
                        setForm({ ...form, short_code: e.target.value.toUpperCase().slice(0, 6) })
                      }
                      disabled={!canEditSettings}
                      placeholder="e.g. CMB"
                      className="font-mono uppercase"
                    />
                    <p className="mt-1 text-[11px] text-[#829089]">
                      3-6 letter code used in auto-generated invoices, customers, and suppliers.
                    </p>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Legal / Registered Name
                    </label>
                    <Input
                      value={form.legal_name}
                      onChange={(e) => setForm({ ...form, legal_name: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="e.g. Serendib Holdings (Pvt) Ltd"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Tax / VAT Registration Number (TIN)
                    </label>
                    <Input
                      value={form.tax_id}
                      onChange={(e) => setForm({ ...form, tax_id: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="e.g. 114567890-7000"
                      className="font-mono"
                    />
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-5 border-t border-[#e8efeb] pt-5">
                  <div className="flex items-center gap-4">
                    {logoQuery.isLoading ? (
                      <div className="h-16 w-16 animate-pulse rounded-xl bg-[#eff4f1]" />
                    ) : logoPreviewURL ? (
                      <img
                        src={logoPreviewURL}
                        alt={`${form.legal_name || form.tenant_name || "Organization"} logo preview`}
                        className="h-16 w-16 rounded-xl border border-[#e4ece7] object-contain p-1"
                      />
                    ) : (
                      <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-dashed border-[#cbd8d0] text-[10px] text-[#829089]">
                        No logo
                      </div>
                    )}
                    <div>
                      <h3 className="m-0 text-sm font-semibold text-[#16261e]">Voucher logo</h3>
                      <p className="mt-1 text-xs text-[#6b7d73]">
                        PNG or JPEG, up to 2 MiB. Shown on printable transaction vouchers.
                      </p>
                      {logoQuery.isError && (
                        <p role="alert" className="mt-1 text-xs text-[#b42318]">
                          {logoQuery.error instanceof Error
                            ? logoQuery.error.message
                            : "Could not load the current logo."}
                        </p>
                      )}
                      {uploadLogoMutation.isError && (
                        <p role="alert" className="mt-1 text-xs text-[#b42318]">
                          {uploadLogoMutation.error instanceof Error
                            ? uploadLogoMutation.error.message
                            : "Could not upload the logo."}
                        </p>
                      )}
                    </div>
                  </div>
                  <label className="inline-flex cursor-pointer items-center rounded-lg border border-[#cbd8d0] px-3 py-2 text-xs font-semibold text-[#2b3d33] transition-colors hover:bg-[#f2f7f4]">
                    {uploadLogoMutation.isPending
                      ? "Uploading..."
                      : logoPreviewURL
                        ? "Replace logo"
                        : "Upload logo"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="sr-only"
                      disabled={!canEditSettings || uploadLogoMutation.isPending}
                      onChange={handleLogoSelection}
                    />
                  </label>
                </div>
              </Card>

              <Card className="p-6">
                <h2 className="mb-4 text-[15px] font-bold text-[#16261e]">
                  Contact &amp; Regional Preferences
                </h2>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Contact Email
                    </label>
                    <Input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="accounts@company.lk"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Contact Phone
                    </label>
                    <Input
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="+94 11 234 5678"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Street Address
                    </label>
                    <Input
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="No. 42, Galle Road, Colombo 03"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      City
                    </label>
                    <Input
                      value={form.city}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="Colombo"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Country
                    </label>
                    <Input
                      value={form.country}
                      onChange={(e) => setForm({ ...form, country: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="Sri Lanka"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Base Currency
                    </label>
                    <Input
                      value={form.base_currency}
                      onChange={(e) =>
                        setForm({ ...form, base_currency: e.target.value.toUpperCase().slice(0, 3) })
                      }
                      disabled={!canEditSettings}
                      className="font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Fiscal Year Start Month
                    </label>
                    <CustomSelect
                      ariaLabel="Fiscal Year Start Month"
                      variant="form"
                      value={String(form.fiscal_year_start_month)}
                      onChange={(v) =>
                        setForm({ ...form, fiscal_year_start_month: Number(v) })
                      }
                      disabled={!canEditSettings}
                      options={MONTHS.map((m) => ({
                        value: String(m.value),
                        label: m.label,
                      }))}
                    />
                  </div>
                </div>
              </Card>
            </form>
          )}

          {/* TAB 2: INVOICING & DOCUMENTS */}
          {tab === "invoicing" && (
            <form onSubmit={handleSaveSettings} className="space-y-5">
              {tenantType === "branch" && (
                <Card className="p-6">
                  <div className="mb-4 flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#07865e]" />
                    <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                      Auto-Generated Document Sequences
                    </h2>
                  </div>
                  <p className="mb-4 text-xs text-[#6b7d73]">
                    Document numbers are generated atomically by the server using your branch short code to guarantee zero conflicts across branches.
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7d73]">
                        Next Invoice
                      </div>
                      <div className="mt-1.5 font-mono text-sm font-bold text-[#16261e]">
                        {nextInvoiceQuery.data?.next_number ?? "Auto-assigned"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7d73]">
                        Next Customer
                      </div>
                      <div className="mt-1.5 font-mono text-sm font-bold text-[#16261e]">
                        {nextCustomerQuery.data?.next_number ?? "Auto-assigned"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7d73]">
                        Next Supplier
                      </div>
                      <div className="mt-1.5 font-mono text-sm font-bold text-[#16261e]">
                        {nextSupplierQuery.data?.next_number ?? "Auto-assigned"}
                      </div>
                    </div>
                  </div>
                </Card>
              )}

              <Card className="p-6">
                <h2 className="mb-4 text-[15px] font-bold text-[#16261e]">
                  Invoice Defaults &amp; Printed Footer
                </h2>
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                        Default Payment Terms (Days)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        max={365}
                        value={form.default_payment_terms_days}
                        onChange={(e) =>
                          setForm({ ...form, default_payment_terms_days: Number(e.target.value) || 0 })
                        }
                        disabled={!canEditSettings}
                      />
                      <p className="mt-1 text-[11px] text-[#829089]">
                        Used to prefill invoice due dates (0 = Due on receipt, 14 = Net 14, 30 = Net 30).
                      </p>
                    </div>
                    <div className="flex items-center pt-5">
                      <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#2b3d33]">
                        <input
                          type="checkbox"
                          checked={form.show_tax_id_on_invoices}
                          onChange={(e) =>
                            setForm({ ...form, show_tax_id_on_invoices: e.target.checked })
                          }
                          disabled={!canEditSettings}
                          className="h-4 w-4 accent-[#07865e]"
                        />
                        Show VAT / Tax ID on printed invoices &amp; statements
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Bank Transfer / Payment Instructions
                    </label>
                    <textarea
                      rows={3}
                      value={form.bank_payment_instructions}
                      onChange={(e) =>
                        setForm({ ...form, bank_payment_instructions: e.target.value })
                      }
                      disabled={!canEditSettings}
                      placeholder="Bank: Commercial Bank of Ceylon · Account: 1000-2345-6789 · Branch: Colombo City"
                      className="w-full rounded-[10px] border border-[#d6e1db] bg-white p-3 text-xs text-[#16261e] outline-none focus:border-[#07865e]"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Default Invoice Footer Note
                    </label>
                    <Input
                      value={form.invoice_footer_note}
                      onChange={(e) => setForm({ ...form, invoice_footer_note: e.target.value })}
                      disabled={!canEditSettings}
                      placeholder="Thank you for your business."
                    />
                  </div>
                </div>
              </Card>
            </form>
          )}

          {/* TAB 3: FINANCIAL CONTROLS */}
          {tab === "controls" && (
            <form onSubmit={handleSavePolicy} className="space-y-5">
              <Card className="p-6">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal className="h-4 w-4 text-[#07865e]" />
                      <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                        Financial Approval Thresholds &amp; Mandatory Controls
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-[#6b7d73]">
                      Effective policy source:{" "}
                      <span className="font-semibold capitalize text-[#16261e]">
                        {policyQuery.data?.effective_source ?? "Default"}
                      </span>
                      . Entries above these thresholds, cheques, and backdated postings are enforced by the backend ledger.
                    </p>
                  </div>

                  {canEditPolicyDirectly ? (
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={savePolicyMutation.isPending}
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savePolicyMutation.isPending ? "Saving..." : "Save Controls"}
                    </Button>
                  ) : (
                    <Link
                      href="/permissions"
                      className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#dce5e0] bg-white px-3.5 text-xs font-semibold text-[#16261e] no-underline hover:border-[#07865e] hover:text-[#07865e]"
                    >
                      Request Limit Change
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Mandatory Approval Threshold (LKR)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      value={mandatoryThreshold}
                      onChange={(e) => setMandatoryThreshold(e.target.value)}
                      disabled={!canEditPolicyDirectly}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Outgoing / Expense Approval Threshold (LKR)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      value={outgoingThreshold}
                      onChange={(e) => setOutgoingThreshold(e.target.value)}
                      disabled={!canEditPolicyDirectly}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Petty Cash Voucher Cap (LKR)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      value={pettyCashCap}
                      onChange={(e) => setPettyCashCap(e.target.value)}
                      disabled={!canEditPolicyDirectly}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Cash Close Variance Tolerance (LKR)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      value={cashCloseTolerance}
                      onChange={(e) => setCashCloseTolerance(e.target.value)}
                      disabled={!canEditPolicyDirectly}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Period Lock Date (No Backdating)
                    </label>
                    <Input
                      type="date"
                      value={periodLockDate}
                      onChange={(e) => setPeriodLockDate(e.target.value)}
                      disabled={!canEditPolicyDirectly}
                    />
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap gap-6 border-t border-[#ebf1ed] pt-4">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#2b3d33]">
                    <input
                      type="checkbox"
                      checked={requireChequeApproval}
                      onChange={(e) => setRequireChequeApproval(e.target.checked)}
                      disabled={!canEditPolicyDirectly}
                      className="h-4 w-4 accent-[#07865e]"
                    />
                    Require approval for all cheque entries
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#2b3d33]">
                    <input
                      type="checkbox"
                      checked={requireOutgoingApproval}
                      onChange={(e) => setRequireOutgoingApproval(e.target.checked)}
                      disabled={!canEditPolicyDirectly}
                      className="h-4 w-4 accent-[#07865e]"
                    />
                    Require approval for outgoings above limit
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#2b3d33]">
                    <input
                      type="checkbox"
                      checked={enforceCreditLimit}
                      onChange={(e) => setEnforceCreditLimit(e.target.checked)}
                      disabled={!canEditPolicyDirectly}
                      className="h-4 w-4 accent-[#07865e]"
                    />
                    Enforce customer credit limits on invoices
                  </label>
                </div>
              </Card>
            </form>
          )}

          {/* TAB 4: OPERATIONS & GOVERNANCE */}
          {tab === "operations" && (
            <div className="space-y-5">
              <Card className="p-6">
                <div className="mb-4 flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-[#07865e]" />
                  <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                    Daily Operations &amp; Alerts
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Day-End Cash Close Reminder Time
                    </label>
                    <Input
                      type="time"
                      value={form.daily_close_reminder_time}
                      onChange={(e) =>
                        setForm({ ...form, daily_close_reminder_time: e.target.value })
                      }
                      disabled={!canEditSettings}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                      Low Cash Alert Threshold (LKR)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      value={form.low_cash_alert_threshold_lkr}
                      onChange={(e) =>
                        setForm({ ...form, low_cash_alert_threshold_lkr: e.target.value })
                      }
                      disabled={!canEditSettings}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#2b3d33]">
                      <input
                        type="checkbox"
                        checked={form.require_receipt_for_expenses}
                        onChange={(e) =>
                          setForm({ ...form, require_receipt_for_expenses: e.target.checked })
                        }
                        disabled={!canEditSettings}
                        className="h-4 w-4 accent-[#07865e]"
                      />
                      Require supporting receipt or voucher reference on all expense entries
                    </label>
                  </div>
                </div>
              </Card>

              <Card className="p-6">
                <div className="mb-4 flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#07865e]" />
                  <h2 className="m-0 text-[15px] font-bold text-[#16261e]">
                    Related Governance &amp; Administration
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Link
                    href="/permissions"
                    className="flex items-center justify-between rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-4 no-underline transition-colors hover:border-[#07865e] hover:bg-[#effaf4]"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#16261e]">Role Capabilities</div>
                      <div className="mt-0.5 text-[11px] text-[#6b7d73]">
                        Configure staff permissions &amp; solo-branch mode
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-[#07865e]" />
                  </Link>

                  <Link
                    href="/month-end-close"
                    className="flex items-center justify-between rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-4 no-underline transition-colors hover:border-[#07865e] hover:bg-[#effaf4]"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#16261e]">Month-End Close</div>
                      <div className="mt-0.5 text-[11px] text-[#6b7d73]">
                        Checklist &amp; period lock controls
                      </div>
                    </div>
                    <CheckCircle2 className="h-4 w-4 text-[#07865e]" />
                  </Link>

                  {tenantType === "firm" ? (
                    <Link
                      href="/subscriptions"
                      className="flex items-center justify-between rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-4 no-underline transition-colors hover:border-[#07865e] hover:bg-[#effaf4]"
                    >
                      <div>
                        <div className="text-xs font-bold text-[#16261e]">Subscription &amp; Billing</div>
                        <div className="mt-0.5 text-[11px] text-[#6b7d73]">
                          Plan tier, quotas, and payment receipts
                        </div>
                      </div>
                      <CreditCard className="h-4 w-4 text-[#07865e]" />
                    </Link>
                  ) : (
                    <Link
                      href="/daily-close"
                      className="flex items-center justify-between rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-4 no-underline transition-colors hover:border-[#07865e] hover:bg-[#effaf4]"
                    >
                      <div>
                        <div className="text-xs font-bold text-[#16261e]">Day-End Cash Close</div>
                        <div className="mt-0.5 text-[11px] text-[#6b7d73]">
                          Daily drawer counts &amp; sign-offs
                        </div>
                      </div>
                      <ArrowUpRight className="h-4 w-4 text-[#07865e]" />
                    </Link>
                  )}
                </div>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
