"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CheckCircle2,
  Eye,
  Mail,
  Megaphone,
  Pin,
  PinOff,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import {
  listBroadcastReceipts,
  listBroadcasts,
  listBroadcastTargets,
  previewBroadcast,
  retryBroadcastEmails,
  sendBroadcast,
  unpinBroadcast,
  type BroadcastItem,
} from "@/lib/api/communications";
import { Button, Card, Input } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { Drawer } from "@/components/ui/drawer";

interface CommunicationsConsoleProps {
  accessToken: string;
  authScope: "workspace" | "admin";
  eyebrow: string;
  title: string;
  subtitle: string;
  onNotify?: (msg: string, isError?: boolean) => void;
}

type CommTab = "compose" | "history" | "templates";

const ROLE_OPTIONS = [
  { id: "firm_admin", label: "Firm Admin" },
  { id: "business_owner", label: "Business Owner" },
  { id: "branch_admin", label: "Branch Admin" },
  { id: "accountant", label: "Accountant" },
  { id: "cashier", label: "Cashier" },
  { id: "salesperson", label: "Salesperson" },
  { id: "viewer", label: "Viewer" },
];

const QUICK_TEMPLATES = [
  {
    name: "Month-End Close Cutoff",
    category: "compliance",
    severity: "warning",
    title: "Month-End Close Cutoff Tonight at 6:00 PM",
    body: "Please ensure all pending invoices, bank reconciliations, and journal approvals are completed before 6:00 PM today. The accounting period will be locked immediately after verification.",
    link_url: "/month-end-close",
    send_email: true,
    pin_banner: true,
  },
  {
    name: "Tax / IRD Filing Reminder",
    category: "compliance",
    severity: "info",
    title: "Upcoming VAT / SVAT Filing Preparation",
    body: "Kindly verify all supplier bills, customer tax invoices, and trial balance figures before the 15th so our tax filing can be finalized on schedule.",
    link_url: "/reports",
    send_email: true,
    pin_banner: false,
  },
  {
    name: "Day-End Cash Count Audit",
    category: "operations",
    severity: "warning",
    title: "Mandatory Cash Drawer Count & Sign-Off",
    body: "All branches must complete their physical cash denomination count and submit their Day-End Cash Close before leaving today. Variances above tolerance require Branch Admin approval.",
    link_url: "/daily-close",
    send_email: false,
    pin_banner: true,
  },
  {
    name: "Scheduled System Maintenance",
    category: "maintenance",
    severity: "critical",
    title: "Scheduled Maintenance Window — Sunday 2:00 AM IST",
    body: "BookKeeper will undergo routine database optimization this Sunday from 2:00 AM to 2:30 AM IST. Please save any draft journal entries beforehand.",
    link_url: "",
    send_email: true,
    pin_banner: true,
  },
];

export function CommunicationsConsole({
  accessToken,
  authScope,
  eyebrow,
  title,
  subtitle,
  onNotify,
}: CommunicationsConsoleProps) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<CommTab>("compose");
  const [localToast, setLocalToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const notify = (msg: string, isError?: boolean) => {
    if (onNotify) {
      onNotify(msg, isError);
    } else {
      setLocalToast({ msg, isError });
      window.setTimeout(() => setLocalToast(null), 4000);
    }
  };

  // Compose state
  const [targetMode, setTargetMode] = useState<"scope_all" | "tenants" | "users">("scope_all");
  const [selectedTenants, setSelectedTenants] = useState<string[]>([]);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [category, setCategory] = useState("announcement");
  const [severity, setSeverity] = useState("info");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [pinBanner, setPinBanner] = useState(false);
  const [requireAck, setRequireAck] = useState(false);
  const [expiresInHours, setExpiresInHours] = useState("24");

  // Preview state
  const [previewCount, setPreviewCount] = useState<{ recipient_count: number; tenant_count: number } | null>(null);

  // Receipts modal state
  const [inspectBroadcast, setInspectBroadcast] = useState<BroadcastItem | null>(null);

  const targetsQuery = useQuery({
    queryKey: ["comm-targets", authScope],
    queryFn: () => listBroadcastTargets(accessToken, authScope),
    enabled: Boolean(accessToken),
  });

  const broadcastsQuery = useQuery({
    queryKey: ["comm-broadcasts", authScope],
    queryFn: () => listBroadcasts(accessToken, authScope),
    enabled: Boolean(accessToken),
  });

  const receiptsQuery = useQuery({
    queryKey: ["comm-receipts", authScope, inspectBroadcast?.id],
    queryFn: () => listBroadcastReceipts(accessToken, inspectBroadcast!.id, authScope),
    enabled: Boolean(accessToken && inspectBroadcast?.id),
  });

  // Live recipient preview
  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    void previewBroadcast(
      accessToken,
      {
        target_mode: targetMode,
        target_tenant_ids: selectedTenants,
        target_roles: selectedRoles,
        target_user_ids: selectedUsers,
      },
      authScope,
    )
      .then((res) => {
        if (!cancelled) setPreviewCount(res);
      })
      .catch(() => {
        if (!cancelled) setPreviewCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, authScope, targetMode, selectedTenants, selectedRoles, selectedUsers]);

  const sendMutation = useMutation({
    mutationFn: () =>
      sendBroadcast(
        accessToken,
        {
          target_mode: targetMode,
          target_tenant_ids: selectedTenants,
          target_roles: selectedRoles,
          target_user_ids: selectedUsers,
          category,
          severity,
          title: subject,
          body,
          link_url: linkUrl,
          send_email: sendEmail,
          pin_banner: pinBanner,
          require_ack: requireAck,
          expires_in_hours: Math.max(1, Number(expiresInHours) || 24),
        },
        authScope,
      ),
    onSuccess: (res) => {
      notify(`Broadcast sent to ${res.recipient_count} active user(s).`);
      setSubject("");
      setBody("");
      setLinkUrl("");
      setPinBanner(false);
      setRequireAck(false);
      void queryClient.invalidateQueries({ queryKey: ["comm-broadcasts", authScope] });
      setTab("history");
    },
    onError: (err) => {
      notify(err instanceof Error ? err.message : "Failed to send broadcast.", true);
    },
  });

  const unpinMutation = useMutation({
    mutationFn: (id: string) => unpinBroadcast(accessToken, id, authScope),
    onSuccess: () => {
      notify("Pinned banner removed.");
      void queryClient.invalidateQueries({ queryKey: ["comm-broadcasts", authScope] });
    },
    onError: (err) => notify(err instanceof Error ? err.message : "Failed to unpin.", true),
  });

  const retryEmailMutation = useMutation({
    mutationFn: (id: string) => retryBroadcastEmails(accessToken, id, authScope),
    onSuccess: (res) => {
      notify(`Queued ${res.queued} email(s) for retry.`);
      window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["comm-broadcasts", authScope] });
      }, 1500);
    },
    onError: (err) => notify(err instanceof Error ? err.message : "Failed to retry emails.", true),
  });

  function toggleItem(list: string[], id: string, setter: (next: string[]) => void) {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  function handleSend(e: FormEvent) {
    e.preventDefault();
    sendMutation.mutate();
  }

  const tenants = targetsQuery.data?.tenants ?? [];
  const users = targetsQuery.data?.users ?? [];
  const broadcasts = broadcastsQuery.data?.broadcasts ?? [];

  return (
    <div className="space-y-6">
      {localToast && (
        <div
          className={`fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            localToast.isError
              ? "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]"
              : "border-[#cde8db] bg-[#effaf4] text-[#056b4b]"
          }`}
        >
          {localToast.msg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#07865e]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#07865e]" />
            {eyebrow}
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-[-0.025em] text-[#16261e]">{title}</h1>
          <p className="mt-1 text-xs text-[#6b7d73]">{subtitle}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#e4ece7] bg-white p-1.5">
        {[
          { id: "compose" as const, label: "Compose & Send" },
          { id: "history" as const, label: `Sent History (${broadcasts.length})` },
          { id: "templates" as const, label: "Quick Templates" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              tab === t.id
                ? "bg-[#07865e] text-white shadow-xs"
                : "bg-transparent text-[#53645b] hover:bg-[#f2f7f4] hover:text-[#16261e]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: COMPOSE */}
      {tab === "compose" && (
        <form onSubmit={handleSend} className="space-y-5">
          <Card className="p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#07865e]" />
                <h2 className="m-0 text-[15px] font-bold text-[#16261e]">1. Target Audience</h2>
              </div>
              {previewCount && (
                <span className="rounded-full border border-[#cde8db] bg-[#effaf4] px-3 py-1 text-xs font-semibold text-[#056b4b]">
                  Will reach <strong>{previewCount.recipient_count}</strong> active user(s) across{" "}
                  <strong>{previewCount.tenant_count}</strong> unit(s)
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {[
                { id: "scope_all" as const, label: "All in my scope", desc: "Every active user under your hierarchy" },
                { id: "tenants" as const, label: "Selected units", desc: "Pick specific firms, businesses, or branches" },
                { id: "users" as const, label: "Specific users", desc: "Hand-pick individual staff members" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTargetMode(m.id)}
                  className={`cursor-pointer rounded-xl border p-3.5 text-left transition-colors ${
                    targetMode === m.id
                      ? "border-[#07865e] bg-[#effaf4]"
                      : "border-[#e4ece7] bg-[#f8fbf9] hover:border-[#b7d6c7]"
                  }`}
                >
                  <div className="text-xs font-bold text-[#16261e]">{m.label}</div>
                  <div className="mt-0.5 text-[11px] text-[#6b7d73]">{m.desc}</div>
                </button>
              ))}
            </div>

            {targetMode === "tenants" && (
              <div className="mt-4">
                <div className="mb-2 text-xs font-semibold text-[#2b3d33]">
                  Select Firms / Businesses / Branches ({selectedTenants.length} selected)
                </div>
                <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-xl border border-[#e4ece7] bg-[#fbfcfb] p-3">
                  {tenants.map((t) => {
                    const active = selectedTenants.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleItem(selectedTenants, t.id, setSelectedTenants)}
                        className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-[#07865e] bg-[#07865e] text-white"
                            : "border-[#dce6e0] bg-white text-[#2b3d33] hover:border-[#07865e]"
                        }`}
                      >
                        {t.name}{" "}
                        <span className="opacity-75 text-[10px] uppercase">({t.type})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {targetMode === "users" && (
              <div className="mt-4">
                <div className="mb-2 text-xs font-semibold text-[#2b3d33]">
                  Select Specific Users ({selectedUsers.length} selected)
                </div>
                <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto rounded-xl border border-[#e4ece7] bg-[#fbfcfb] p-3">
                  {users.map((u) => {
                    const active = selectedUsers.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => toggleItem(selectedUsers, u.id, setSelectedUsers)}
                        className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-[#07865e] bg-[#07865e] text-white"
                            : "border-[#dce6e0] bg-white text-[#2b3d33] hover:border-[#07865e]"
                        }`}
                      >
                        {u.email} <span className="opacity-75 text-[10px]">· {u.tenant_name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {targetMode !== "users" && (
              <div className="mt-4">
                <div className="mb-2 text-xs font-semibold text-[#2b3d33]">
                  Optional Role Filter (leave empty for all roles)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ROLE_OPTIONS.map((r) => {
                    const active = selectedRoles.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => toggleItem(selectedRoles, r.id, setSelectedRoles)}
                        className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          active
                            ? "border-[#07865e] bg-[#effaf4] text-[#056b4b]"
                            : "border-[#e4ece7] bg-white text-[#53645b] hover:border-[#07865e]"
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          <Card className="p-6">
            <div className="mb-4 flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-[#07865e]" />
              <h2 className="m-0 text-[15px] font-bold text-[#16261e]">2. Message &amp; Delivery</h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Category</label>
                <CustomSelect
                  ariaLabel="Category"
                  variant="form"
                  value={category}
                  onChange={setCategory}
                  options={[
                    { value: "announcement", label: "Announcement" },
                    { value: "compliance", label: "Compliance / Audit" },
                    { value: "operations", label: "Operations" },
                    { value: "billing", label: "Billing & Quotas" },
                    { value: "maintenance", label: "System Maintenance" },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">Severity</label>
                <CustomSelect
                  ariaLabel="Severity"
                  variant="form"
                  value={severity}
                  onChange={setSeverity}
                  options={[
                    { value: "info", label: "Info (Standard)" },
                    { value: "success", label: "Success / Release" },
                    { value: "warning", label: "Warning / Deadline" },
                    { value: "critical", label: "Critical / Urgent" },
                  ]}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                  Subject / Title *
                </label>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Month-End Close Cutoff Tonight at 6:00 PM"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                  Message Body *
                </label>
                <textarea
                  rows={4}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write a clear, actionable message for your team..."
                  required
                  className="w-full rounded-[10px] border border-[#d6e1db] bg-white p-3 text-xs text-[#16261e] outline-none focus:border-[#07865e]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-[#2b3d33]">
                  Optional Action Link (e.g. /month-end-close or /daily-close)
                </label>
                <Input
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="/daily-close"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-6 border-t border-[#ebf1ed] pt-4">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#056b4b]">
                <Bell className="h-3.5 w-3.5" />
                In-App Bell (Always on)
              </span>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#2b3d33]">
                <input
                  type="checkbox"
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                  className="h-4 w-4 accent-[#07865e]"
                />
                <Mail className="h-3.5 w-3.5 text-[#07865e]" />
                Send Branded Email
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#2b3d33]">
                <input
                  type="checkbox"
                  checked={pinBanner}
                  onChange={(e) => setPinBanner(e.target.checked)}
                  className="h-4 w-4 accent-[#07865e]"
                />
                <Pin className="h-3.5 w-3.5 text-[#d97706]" />
                Pin as Top Workspace Banner
              </label>
              {pinBanner && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#6b7d73]">Expires in (hours):</span>
                  <Input
                    type="number"
                    min={1}
                    max={720}
                    value={expiresInHours}
                    onChange={(e) => setExpiresInHours(e.target.value)}
                    className="w-20"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <Button
                type="submit"
                variant="primary"
                disabled={sendMutation.isPending || (previewCount?.recipient_count ?? 0) === 0}
              >
                <Send className="h-3.5 w-3.5" />
                {sendMutation.isPending ? "Sending..." : "Send Broadcast"}
              </Button>
            </div>
          </Card>
        </form>
      )}

      {/* TAB 2: SENT HISTORY */}
      {tab === "history" && (
        <Card className="p-5">
          {broadcasts.length === 0 ? (
            <div className="py-12 text-center">
              <Megaphone className="mx-auto h-7 w-7 text-[#9aa8a0]" />
              <p className="mt-2 text-sm font-bold text-[#16261e]">No broadcasts sent yet</p>
              <p className="mt-1 text-xs text-[#6b7d73]">
                Compose your first targeted announcement to notify staff via bell, banner, or email.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#ebf1ed]">
              {broadcasts.map((b) => (
                <div key={b.id} className="flex flex-wrap items-start justify-between gap-4 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#16261e]">{b.title}</span>
                      <span className="rounded-full bg-[#f2f7f4] px-2 py-0.5 text-[10px] font-bold uppercase text-[#53645b]">
                        {b.category}
                      </span>
                      {b.pin_banner && (
                        <span className="rounded-full bg-[#fffbeb] px-2 py-0.5 text-[10px] font-bold text-[#b45309]">
                          Pinned Banner
                        </span>
                      )}
                      {b.send_email && (
                        <span className="rounded-full bg-[#effaf4] px-2 py-0.5 text-[10px] font-bold text-[#056b4b]">
                          Email ({b.email_sent_count}/{b.recipient_count})
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#53645b]">{b.body}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#829089]">
                      <span>{b.target_summary}</span>
                      <span>·</span>
                      <span>
                        Acknowledged: <strong className="text-[#16261e]">{b.ack_count}/{b.recipient_count}</strong>
                      </span>
                      <span>·</span>
                      <span>{new Date(b.created_at).toLocaleString()}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {b.send_email && b.email_sent_count < b.recipient_count && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={retryEmailMutation.isPending}
                        onClick={() => retryEmailMutation.mutate(b.id)}
                      >
                        <Mail className="h-3.5 w-3.5" />
                        Retry Emails
                      </Button>
                    )}
                    {b.pin_banner && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={unpinMutation.isPending}
                        onClick={() => unpinMutation.mutate(b.id)}
                      >
                        <PinOff className="h-3.5 w-3.5" />
                        Unpin
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => setInspectBroadcast(b)}>
                      <Eye className="h-3.5 w-3.5" />
                      Receipts
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: QUICK TEMPLATES */}
      {tab === "templates" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {QUICK_TEMPLATES.map((tpl) => (
            <Card key={tpl.name} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#07865e]" />
                  <h3 className="m-0 text-sm font-bold text-[#16261e]">{tpl.name}</h3>
                </div>
                <p className="mt-2 text-xs font-semibold text-[#2b3d33]">{tpl.title}</p>
                <p className="mt-1 text-xs text-[#6b7d73]">{tpl.body}</p>
              </div>
              <div className="mt-4">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setCategory(tpl.category);
                    setSeverity(tpl.severity);
                    setSubject(tpl.title);
                    setBody(tpl.body);
                    setLinkUrl(tpl.link_url);
                    setSendEmail(tpl.send_email);
                    setPinBanner(tpl.pin_banner);
                    setTab("compose");
                    notify(`Loaded "${tpl.name}" template.`);
                  }}
                >
                  Use Template
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Read Receipts Modal */}
      <Drawer
        open={Boolean(inspectBroadcast)}
        onClose={() => setInspectBroadcast(null)}
        title={inspectBroadcast?.title ?? "Delivery & Read Receipts"}
        subtitle={inspectBroadcast?.target_summary}
      >
        <div className="space-y-2 text-xs">
          {(receiptsQuery.data?.receipts ?? []).map((r) => (
            <div
              key={r.user_id}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#ebf1ed] bg-[#f8fbf9] px-3.5 py-2.5"
            >
              <div>
                <div className="font-bold text-[#16261e]">{r.email}</div>
                <div className="text-[11px] text-[#6b7d73]">
                  {r.tenant_name} · {r.role}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {r.email_status === "sent" && (
                  <span className="rounded-full bg-[#effaf4] px-2 py-0.5 text-[10px] font-bold text-[#056b4b]">
                    Email sent
                  </span>
                )}
                {r.acknowledged_at ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#effaf4] px-2 py-0.5 text-[10px] font-bold text-[#056b4b]">
                    <CheckCircle2 className="h-3 w-3" />
                    Acknowledged
                  </span>
                ) : (
                  <span className="rounded-full bg-[#f3f4f6] px-2 py-0.5 text-[10px] font-semibold text-[#6b7280]">
                    Pending
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </Drawer>
    </div>
  );
}
