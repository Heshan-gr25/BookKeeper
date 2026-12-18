"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Save } from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  createPolicyChangeRequest,
  getBranchCapabilities,
  getGovernancePolicy,
  listPolicyChangeRequests,
  resetBranchCapabilities,
  reviewPolicyChangeRequest,
  saveBranchCapabilities,
  upsertGovernancePolicy,
  type BranchCapabilitiesMatrix,
  type GovernancePolicy,
} from "@/lib/api/workspace";
import {
  Button,
  Card,
  Input,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import { formatLKR } from "@/components/admin/admin-types";

type ModuleTab = "accounting" | "cash_bank" | "sales" | "suppliers_ap" | "reports_admin";

const ROLE_COLUMNS = [
  { key: "branch_admin", label: "Branch Admin" },
  { key: "accountant", label: "Accountant" },
  { key: "cashier", label: "Cashier" },
  { key: "salesperson", label: "Salesperson" },
  { key: "viewer", label: "Viewer" },
] as const;

const MODULE_TABS: {
  id: ModuleTab;
  label: string;
  capabilities: { key: string; label: string; description: string }[];
}[] = [
  {
    id: "accounting",
    label: "Account Management",
    capabilities: [
      {
        key: "accounts:manage",
        label: "Allow Chart of Accounts Management",
        description:
          "Create, edit, and activate/deactivate branch posting accounts.",
      },
      {
        key: "journal:write",
        label: "Allow Journal Entry Drafting & Submission",
        description:
          "Create balanced draft journals and submit or cancel them.",
      },
      {
        key: "journal:approve",
        label: "Allow Journal Approval & Rejection",
        description: "Review pending journal entries in the approval queue.",
      },
      {
        key: "journal:post",
        label: "Allow Posting to General Ledger",
        description:
          "Finalize approved entries into immutable general ledger records.",
      },
      {
        key: "journal:reverse",
        label: "Allow Posted Journal Reversals",
        description: "Generate balanced reversing entries for posted journals.",
      },
    ],
  },
  {
    id: "cash_bank",
    label: "Cash & Banking",
    capabilities: [
      {
        key: "cashbook:write",
        label: "Allow Cash Book Entries & Receipts",
        description: "Record cash receipts and cash payments in the Cash Book.",
      },
      {
        key: "pettycash:manage",
        label: "Allow Petty Cash Management",
        description:
          "Record petty cash expenses, allocations, and replenishments.",
      },
      {
        key: "bank:reconcile",
        label: "Allow Bank Book & Reconciliation Matching",
        description:
          "Record bank deposits, withdrawals, and match statement lines against the Bank Book.",
      },
      {
        key: "bank:statement_import",
        label: "Allow Bank Statement CSV Import",
        description:
          "Upload bank statement CSV files or add manual statement lines for reconciliation.",
      },
      {
        key: "bank:cheque_issue",
        label: "Allow Cheque Issuance & Recording",
        description:
          "Record outgoing and incoming cheque entries in the Bank Book.",
      },
    ],
  },
  {
    id: "sales",
    label: "Customer & Sales",
    capabilities: [
      {
        key: "customers:manage",
        label: "Allow Customer Profile Management",
        description:
          "Create, edit, and activate/deactivate branch customer profiles.",
      },
      {
        key: "customers:credit_limit",
        label: "Allow Customer Credit Limit Changes",
        description:
          "Set or adjust customer credit limits for receivables risk control.",
      },
      {
        key: "sales:write",
        label: "Allow Invoicing & Sales Book",
        description:
          "Create draft invoices, send invoices to customers, and record sales.",
      },
      {
        key: "invoices:payment",
        label: "Allow Invoice Payment Collection",
        description:
          "Record full or partial customer payments against sent invoices.",
      },
      {
        key: "invoices:cancel",
        label: "Allow Invoice Cancellation / Void",
        description: "Cancel draft or unpaid sent invoices.",
      },
    ],
  },
  {
    id: "suppliers_ap",
    label: "Suppliers & AP",
    capabilities: [
      {
        key: "suppliers:manage",
        label: "Allow Supplier Profile Management",
        description:
          "Create, edit, and activate/deactivate branch vendor profiles.",
      },
      {
        key: "bills:write",
        label: "Allow Supplier Bills & Expenses",
        description:
          "Record incoming supplier bills and operating expense payables.",
      },
      {
        key: "bills:pay",
        label: "Allow Supplier Bill Payments",
        description:
          "Record outgoing cash or bank payments against open supplier bills.",
      },
    ],
  },
  {
    id: "reports_admin",
    label: "Reports & Administration",
    capabilities: [
      {
        key: "reports:view",
        label: "Allow Financial Reports View",
        description:
          "View Trial Balance, Profit & Loss, Balance Sheet, Cash Flow, and AR Aging.",
      },
      {
        key: "reports:export",
        label: "Allow Financial Report CSV Export & Print",
        description:
          "Download CSV exports and print formal branch financial statements.",
      },
      {
        key: "period:close",
        label: "Allow Period Close & Lock Management",
        description:
          "Lock accounting periods during month-end close to prevent backdated edits.",
      },
      {
        key: "audit:view",
        label: "Allow Branch Audit Log View",
        description:
          "Inspect branch audit trails. Restricted to branch administrators; unavailable to operational and viewer roles.",
      },
      {
        key: "users:manage",
        label: "Allow Branch User Management",
        description:
          "Invite, activate, and manage staff accounts in this branch.",
      },
      {
        key: "settings:manage",
        label: "Allow Branch Settings & Governance",
        description:
          "Configure branch preferences and submit governance limit change requests.",
      },
    ],
  },
];

export default function BranchPermissionsPage() {
  const { accessToken, tenant, user } = useWorkspaceSession();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<ModuleTab>("accounting");
  const [draft, setDraft] = useState<BranchCapabilitiesMatrix | null>(null);
  const [policyDraft, setPolicyDraft] = useState<GovernancePolicy | null>(null);
  const [requestReason, setRequestReason] = useState("");
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const isUpperTier =
    user?.role === "firm_admin" ||
    user?.role === "business_owner" ||
    user?.role === "product_owner";

  const query = useQuery({
    queryKey: ["workspace", "branch-capabilities", tenant?.id],
    queryFn: () => getBranchCapabilities(accessToken!),
    enabled: Boolean(accessToken),
  });

  const policyQuery = useQuery({
    queryKey: ["workspace", "governance-policy", tenant?.id],
    queryFn: () => getGovernancePolicy(accessToken!),
    enabled: Boolean(accessToken),
  });

  const requestsQuery = useQuery({
    queryKey: ["workspace", "policy-requests", tenant?.id],
    queryFn: () => listPolicyChangeRequests(accessToken!),
    enabled: Boolean(accessToken),
  });

  useEffect(() => {
    if (query.data) setDraft(query.data);
  }, [query.data]);

  useEffect(() => {
    if (policyQuery.data) setPolicyDraft(policyQuery.data);
  }, [policyQuery.data]);

  const savePolicyMutation = useMutation({
    mutationFn: (p: GovernancePolicy) =>
      upsertGovernancePolicy(accessToken!, p),
    onSuccess: (updated) => {
      setPolicyDraft(updated);
      queryClient.invalidateQueries({
        queryKey: ["workspace", "governance-policy"],
      });
      setFeedback({ kind: "ok", text: "Financial governance policy updated." });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not save governance policy.",
      }),
  });

  const submitRequestMutation = useMutation({
    mutationFn: () =>
      createPolicyChangeRequest(accessToken!, {
        proposed_threshold_lkr:
          policyDraft?.approval_threshold_lkr ?? "1000000.00",
        proposed_outgoing_threshold_lkr:
          policyDraft?.outgoing_threshold_lkr ?? "100000.00",
        proposed_require_cheque_approval:
          policyDraft?.require_cheque_approval ?? true,
        proposed_require_outgoing_approval:
          policyDraft?.require_outgoing_approval ?? true,
        reason: requestReason.trim(),
      }),
    onSuccess: () => {
      setRequestReason("");
      queryClient.invalidateQueries({
        queryKey: ["workspace", "policy-requests"],
      });
      setFeedback({
        kind: "ok",
        text: "Limit change request submitted to Business Owner / Firm Admin for approval.",
      });
    },
    onError: (err) =>
      setFeedback({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not submit limit change request.",
      }),
  });

  const reviewRequestMutation = useMutation({
    mutationFn: (input: {
      id: string;
      action: "approve" | "escalate" | "reject";
      note?: string;
    }) =>
      reviewPolicyChangeRequest(
        accessToken!,
        input.id,
        input.action,
        input.note,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["workspace", "policy-requests"],
      });
      queryClient.invalidateQueries({
        queryKey: ["workspace", "governance-policy"],
      });
      setFeedback({ kind: "ok", text: "Policy change request updated." });
    },
    onError: (err) => {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Failed to update policy change request.",
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (payload: BranchCapabilitiesMatrix) =>
      saveBranchCapabilities(accessToken!, payload),
    onSuccess: (updated) => {
      setDraft(updated);
      queryClient.setQueryData(
        ["workspace", "branch-capabilities", tenant?.id],
        updated,
      );
      setFeedback({
        kind: "ok",
        text: "Branch role capabilities saved and enforced immediately.",
      });
    },
    onError: (err) => {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not save role capabilities.",
      });
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => resetBranchCapabilities(accessToken!),
    onSuccess: (updated) => {
      setDraft(updated);
      queryClient.setQueryData(
        ["workspace", "branch-capabilities", tenant?.id],
        updated,
      );
      setFeedback({
        kind: "ok",
        text: "Branch role capabilities reset to system defaults.",
      });
    },
    onError: (err) => {
      setFeedback({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not reset role capabilities.",
      });
    },
  });

  const isGranted = (roleKey: string, permKey: string): boolean => {
    const row = draft?.roles.find((r) => r.role === roleKey);
    return Boolean(row?.permissions?.[permKey]);
  };

  const isLocked = (roleKey: string, permKey: string): boolean =>
    (roleKey === "branch_admin" && permKey === "journal:post") ||
    (permKey === "audit:view" && roleKey !== "branch_admin");

  const toggleCapability = (roleKey: string, permKey: string) => {
    if (isLocked(roleKey, permKey)) return;
    setFeedback(null);
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        roles: prev.roles.map((r) =>
          r.role === roleKey
            ? {
                ...r,
                permissions: {
                  ...r.permissions,
                  [permKey]: !r.permissions[permKey],
                },
              }
            : r,
        ),
      };
    });
  };

  const currentTab =
    MODULE_TABS.find((t) => t.id === activeTab) ?? MODULE_TABS[0];

  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere] [&_input:not([type=checkbox])]:min-w-0">
      <PageHeader
        title={`${tenant?.name ?? "Branch"} : Role Capabilities`}
        subtitle="Configure branch-specific role permissions and practical approval rules without affecting other branches."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={
                !draft || resetMutation.isPending || saveMutation.isPending
              }
              onClick={() => {
                if (
                  window.confirm(
                    "Reset all role capabilities for this branch to defaults?",
                  )
                ) {
                  resetMutation.mutate();
                }
              }}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" />
              Reset defaults
            </Button>
            <Button
              disabled={
                !draft || saveMutation.isPending || resetMutation.isPending
              }
              onClick={() => draft && saveMutation.mutate(draft)}
            >
              <Save className="mr-1.5 h-4 w-4" />
              {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </div>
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

      <div className="flex flex-wrap gap-1 border-b border-[#e2eae5]">
        {MODULE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? "border-[#07865e] text-[#056b4b]"
                : "border-transparent text-[#6b7d73] hover:text-[#16261e]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <Card
        tabIndex={0}
        role="region"
        aria-label="Role comparison"
        className="min-w-0 overflow-x-auto p-0"
      >
        {query.isError ? (
          <div role="alert" className="p-6 text-sm text-[#b91c1c]">
            {query.error instanceof Error
              ? query.error.message
              : "You do not have permission to view branch role capabilities."}
          </div>
        ) : query.isLoading || !draft ? (
          <div className="p-6 text-sm text-[#6b7d73]">
            Loading branch role capabilities...
          </div>
        ) : (
          <table
            aria-label="Branch role capabilities"
            className="w-full min-w-[44rem] text-left text-sm"
          >
            <thead className="border-b border-[#e8eeea] bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
              <tr>
                <th className="px-5 py-3.5">Capabilities</th>
                {ROLE_COLUMNS.map((col) => (
                  <th key={col.key} className="px-4 py-3.5 text-center">
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef3f0]">
              {currentTab.capabilities.map((cap) => (
                <tr key={cap.key} className="hover:bg-[#fafcfb]">
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-[#16261e]">{cap.label}</p>
                    <p className="text-xs text-[#6b7d73]">{cap.description}</p>
                  </td>
                  {ROLE_COLUMNS.map((col) => {
                    const checked = isGranted(col.key, cap.key);
                    const locked = isLocked(col.key, cap.key);
                    return (
                      <td key={col.key} className="px-4 py-3.5 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${cap.label} for ${col.label}`}
                          title={
                            locked
                              ? "Locked to prevent Branch Admin lockout"
                              : undefined
                          }
                          disabled={locked}
                          checked={checked}
                          onChange={() => toggleCapability(col.key, cap.key)}
                          className="h-4 w-4 cursor-pointer rounded border-[#cbd6d0] accent-[#07865e] disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {draft && (
        <Card className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#6b7d73]">
            Drafting & Approval Controls
          </h3>
          {([
            ["keep_manual_journal_drafts", "Keep manual journals as drafts", "On: save manual journals for editing. Off: post eligible entries or submit for required approval."],
            ["keep_transaction_drafts", "Keep book transactions as drafts", "Applies to Cash, Sales, Petty Cash and Bank transaction entry. Off: complete entries on Save using existing approval rules."],
          ] as const).map(([key, label, description]) => <label key={key} className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={draft.workflow_settings[key] ?? (key === "keep_manual_journal_drafts")} onChange={(event) => setDraft({ ...draft, workflow_settings: { ...draft.workflow_settings, [key]: event.target.checked } })} className="mt-0.5 h-4 w-4 rounded border-[#cbd6d0] accent-[#07865e]" />
            <div><p className="text-sm font-medium text-[#16261e]">{label}</p><p className="text-xs text-[#6b7d73]">{description}</p></div>
          </label>)}
          <p className="text-xs text-[#6b7d73]">These settings apply to new entries in this branch. Posting permissions, approval limits and period locks still apply. Opening cash remains a completed operation.</p>
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={draft.workflow_settings.require_journal_approval}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  workflow_settings: {
                    ...draft.workflow_settings,
                    require_journal_approval: e.target.checked,
                  },
                })
              }
              className="mt-0.5 h-4 w-4 rounded border-[#cbd6d0] accent-[#07865e]"
            />
            <div>
              <p className="text-sm font-medium text-[#16261e]">
                Require journal approval before posting
              </p>
              <p className="text-xs text-[#6b7d73]">
                Turn off for small/solo branches where entries should be posted
                directly without a separate approval step.
              </p>
            </div>
          </label>
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={draft.workflow_settings.allow_branch_admin_self_approval}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  workflow_settings: {
                    ...draft.workflow_settings,
                    allow_branch_admin_self_approval: e.target.checked,
                  },
                })
              }
              className="mt-0.5 h-4 w-4 rounded border-[#cbd6d0] accent-[#07865e]"
            />
            <div>
              <p className="text-sm font-medium text-[#16261e]">
                Allow Branch Admin self-approval (solo branch mode)
              </p>
              <p className="text-xs text-[#6b7d73]">
                Permits a Branch Admin to approve and post their own submitted
                entries when no second approver is available in this branch.
              </p>
            </div>
          </label>
        </Card>
      )}

      {/* Financial Control Thresholds & Escalated Limit Change Requests */}
      {policyDraft && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6b7d73]">
                Financial Approval Thresholds & Mandatory Controls
              </h3>
              <p className="text-xs text-[#6b7d73]">
                Effective policy source:{" "}
                <span className="font-semibold capitalize text-[#16261e]">
                  {policyDraft.effective_source}
                </span>
                . Entries over the threshold, cheques, and high outgoings always
                require approval.
              </p>
            </div>
            {isUpperTier && (
              <Button
                size="sm"
                disabled={savePolicyMutation.isPending}
                onClick={() => savePolicyMutation.mutate(policyDraft)}
              >
                {savePolicyMutation.isPending
                  ? "Saving..."
                  : "Save Policy Directly"}
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="approval_threshold_lkr"
              >
                Mandatory approval threshold (LKR)
              </label>
              <Input
                id="approval_threshold_lkr"
                type="number"
                step="0.01"
                value={policyDraft.approval_threshold_lkr}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    approval_threshold_lkr: e.target.value,
                  })
                }
              />
              <p className="mt-1 text-[11px] text-[#6b7d73]">
                Default: LKR 1,000,000.00. Any entry at or above this amount
                must be approved.
              </p>
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="outgoing_threshold_lkr"
              >
                Outgoing / expense approval threshold (LKR)
              </label>
              <Input
                id="outgoing_threshold_lkr"
                type="number"
                step="0.01"
                value={policyDraft.outgoing_threshold_lkr}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    outgoing_threshold_lkr: e.target.value,
                  })
                }
              />
              <p className="mt-1 text-[11px] text-[#6b7d73]">
                Outgoings and expenses at or above this limit require approval.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="period_lock_date"
              >
                Period lock date (no backdating)
              </label>
              <Input
                id="period_lock_date"
                type="date"
                value={policyDraft.period_lock_date}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    period_lock_date: e.target.value,
                  })
                }
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="petty_cash_voucher_cap_lkr"
              >
                Petty cash voucher cap (LKR)
              </label>
              <Input
                id="petty_cash_voucher_cap_lkr"
                type="number"
                step="0.01"
                value={policyDraft.petty_cash_voucher_cap_lkr}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    petty_cash_voucher_cap_lkr: e.target.value,
                  })
                }
              />
            </div>
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-[#4a5c53]"
                htmlFor="cash_variance_tolerance_lkr"
              >
                Cash close variance tolerance (LKR)
              </label>
              <Input
                id="cash_variance_tolerance_lkr"
                type="number"
                step="0.01"
                value={policyDraft.cash_variance_tolerance_lkr}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    cash_variance_tolerance_lkr: e.target.value,
                  })
                }
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#16261e]">
              <input
                type="checkbox"
                checked={policyDraft.require_cheque_approval}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    require_cheque_approval: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-[#cbd6d0] accent-[#07865e]"
              />
              Require approval for all cheque entries
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#16261e]">
              <input
                type="checkbox"
                checked={policyDraft.require_outgoing_approval}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    require_outgoing_approval: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-[#cbd6d0] accent-[#07865e]"
              />
              Require approval for outgoings / excess money
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#16261e]">
              <input
                type="checkbox"
                checked={policyDraft.enforce_credit_limit}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    enforce_credit_limit: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-[#cbd6d0] accent-[#07865e]"
              />
              Enforce customer credit limits on invoices
            </label>
          </div>

          {!isUpperTier && (
            <div className="rounded-xl border border-[#e2eae5] bg-[#f5f8f6] p-4 space-y-3">
              <p className="text-xs font-semibold text-[#16261e]">
                Request Limit Change (Branch → Business Owner → Firm Admin)
              </p>
              <div className="flex flex-wrap gap-2">
                <Input
                  aria-label="Request reason"
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  placeholder="Explain why this branch needs a limit or control change..."
                  className="flex-1 min-w-[240px] bg-white"
                />
                <Button
                  disabled={
                    requestReason.trim().length < 3 ||
                    submitRequestMutation.isPending
                  }
                  onClick={() => submitRequestMutation.mutate()}
                >
                  {submitRequestMutation.isPending
                    ? "Sending..."
                    : "Submit Request"}
                </Button>
              </div>
            </div>
          )}

          {(requestsQuery.data?.requests ?? []).length > 0 && (
            <div className="space-y-2 pt-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#6b7d73]">
                Policy Change Requests
              </h4>
              <div className="divide-y divide-[#eef3f0] rounded-xl border border-[#e8eeea]">
                {(requestsQuery.data?.requests ?? []).map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#16261e]">
                        {req.branch_name || "Branch"} · Threshold:{" "}
                        {formatLKR(req.proposed_threshold_lkr)} · Outgoing:{" "}
                        {formatLKR(req.proposed_outgoing_threshold_lkr)}
                      </p>
                      <p className="text-[#6b7d73]">{req.reason}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={req.state} />
                      {isUpperTier &&
                        (req.state === "pending_business" ||
                          req.state === "escalated_to_firm") && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                reviewRequestMutation.mutate({
                                  id: req.id,
                                  action: "approve",
                                })
                              }
                              className="rounded-lg bg-[#07865e] px-2.5 py-1 font-medium text-white hover:bg-[#056b4b]"
                            >
                              Approve
                            </button>
                            {req.state === "pending_business" &&
                              user?.role === "business_owner" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    reviewRequestMutation.mutate({
                                      id: req.id,
                                      action: "escalate",
                                    })
                                  }
                                  className="rounded-lg border border-[#d6e2dc] px-2.5 py-1 font-medium text-[#16261e] hover:bg-[#f5f8f6]"
                                >
                                  Escalate to Firm
                                </button>
                              )}
                            <button
                              type="button"
                              onClick={() =>
                                reviewRequestMutation.mutate({
                                  id: req.id,
                                  action: "reject",
                                })
                              }
                              className="rounded-lg border border-[#f3c6cc] px-2.5 py-1 font-medium text-[#a32035] hover:bg-[#fdf2f4]"
                            >
                              Reject
                            </button>
                          </>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
