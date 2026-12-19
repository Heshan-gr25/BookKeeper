"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useAdminSession } from "@/components/admin/admin-shell";
import { useCreateFirmMutation } from "@/hooks/use-admin-queries";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { PasswordStrengthChecklist } from "@/components/ui/password-strength";

function generateCompliantPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*";
  const all = upper + lower + digits + symbols;
  const pick = (set: string) => set[Math.floor(Math.random() * set.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 12) chars.push(pick(all));
  return chars.sort(() => Math.random() - 0.5).join("");
}

function slugifyDomain(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

interface DraftBusiness {
  name: string;
  branches: string[];
  branchInput: string;
}

export default function NewFirmPage() {
  const router = useRouter();
  const { accessToken, notify } = useAdminSession();
  const createFirm = useCreateFirmMutation(accessToken);

  const [companyName, setCompanyName] = useState("");
  const [domain, setDomain] = useState("");
  const [domainTouched, setDomainTouched] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [maxBusinesses, setMaxBusinesses] = useState("3");
  const [maxBranches, setMaxBranches] = useState("10");
  const [maxUsers, setMaxUsers] = useState("25");

  const [setupStructure, setSetupStructure] = useState(true);
  const [expandedIndex, setExpandedIndex] = useState<number>(0);
  const [businesses, setBusinesses] = useState<DraftBusiness[]>([
    { name: "", branches: ["Main Branch"], branchInput: "" },
  ]);
  const [error, setError] = useState<string | null>(null);

  const addBranchesFromInput = (bIdx: number, raw: string) => {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return;
    setBusinesses((prev) =>
      prev.map((biz, i) => {
        if (i !== bIdx) return biz;
        const existing = new Set(biz.branches.map((b) => b.toLowerCase()));
        const uniqueNew = parts.filter((p) => !existing.has(p.toLowerCase()));
        return {
          ...biz,
          branches: [...biz.branches, ...uniqueNew],
          branchInput: "",
        };
      }),
    );
  };

  const removeBranch = (bIdx: number, branchIdx: number) => {
    setBusinesses((prev) =>
      prev.map((biz, i) =>
        i === bIdx
          ? { ...biz, branches: biz.branches.filter((_, j) => j !== branchIdx) }
          : biz,
      ),
    );
  };

  const cleanBusinesses = setupStructure
    ? businesses
        .map((b) => ({
          name: b.name.trim(),
          branches: b.branches.map((br) => br.trim()).filter(Boolean),
        }))
        .filter((b) => b.name.length > 0)
    : [];

  const totalBranchesPlanned = cleanBusinesses.reduce((sum, b) => sum + b.branches.length, 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = companyName.trim();
    const cleanDomain = domain.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !cleanDomain || !cleanEmail.includes("@") || password.length < 8) {
      setError("Please complete Company Name, Domain Slug, Admin Email, and a strong password.");
      return;
    }

    try {
      const res = await createFirm.mutateAsync({
        companyName: cleanName,
        domain: cleanDomain,
        email: cleanEmail,
        password,
        businesses: cleanBusinesses,
        maxBusinesses: maxBusinesses.trim() ? Number(maxBusinesses) : undefined,
        maxBranches: maxBranches.trim() ? Number(maxBranches) : undefined,
        maxUsers: maxUsers.trim() ? Number(maxUsers) : undefined,
      });
      notify(
        cleanBusinesses.length > 0
          ? `Onboarded ${res.tenant.name} with ${cleanBusinesses.length} business(es) and ${totalBranchesPlanned} branch(es).`
          : `Onboarded ${res.tenant.name} (${res.tenant.domain}).`,
      );
      router.push("/admin/firms");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to onboard firm.");
    }
  };

  return (
    <div className="mx-auto min-w-0 max-w-4xl space-y-5 pb-24">
      <PageHeader
        title="Onboard new firm"
        subtitle="Create a firm tenant, set negotiated plan quotas, and optionally provision initial businesses & branches."
        backHref="/admin/firms"
        backLabel="Back to Firms"
      />

      {error && (
        <Card
          role="alert"
          className="border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]"
        >
          {error}
        </Card>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Card 1: Firm & Initial Administrator */}
        <Card className="space-y-5 p-6">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#6b7d73]">
              1. Firm &amp; Initial Administrator
            </h2>
            <p className="mt-0.5 text-xs text-[#6b7d73]">
              Core firm identity and the primary Firm Administrator account.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#16261e]">
                Company Name *
              </label>
              <Input
                required
                placeholder="Serendib Accounting Partners"
                value={companyName}
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  if (!domainTouched) {
                    setDomain(slugifyDomain(e.target.value));
                  }
                }}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#16261e]">
                Tenant Domain Slug *
              </label>
              <Input
                required
                placeholder="serendib-partners"
                className="font-mono text-xs"
                value={domain}
                onChange={(e) => {
                  setDomainTouched(true);
                  setDomain(e.target.value);
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[#eef3f0] pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#16261e]">
                Firm Admin Email *
              </label>
              <Input
                type="email"
                required
                placeholder="admin@serendib.lk"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-[#16261e]">
                  Temporary Password *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateCompliantPassword());
                    setShowPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#07865e] hover:underline"
                >
                  <Sparkles className="h-3 w-3" />
                  Generate strong
                </button>
              </div>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="Minimum 8 characters"
                  className="pr-10 font-mono text-xs"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 p-1 text-[#6b7d73]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <PasswordStrengthChecklist password={password} />
            </div>
          </div>
        </Card>

        {/* Card 2: Contract & Plan Quota Limits */}
        <Card className="space-y-4 p-6">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#6b7d73]">
              2. Contract &amp; Plan Quota Limits
            </h2>
            <p className="mt-0.5 text-xs text-[#6b7d73]">
              Pick a standard plan preset or customize the exact limits agreed with the firm owner.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                { label: "Starter", sub: "1 business · 1 branch · 5 users", b: "1", br: "1", u: "5" },
                { label: "Growth", sub: "3 businesses · 10 branches · 25 users", b: "3", br: "10", u: "25" },
                { label: "Enterprise", sub: "Unlimited businesses, branches & users", b: "", br: "", u: "" },
              ] as const
            ).map((preset) => {
              const active =
                maxBusinesses === preset.b &&
                maxBranches === preset.br &&
                maxUsers === preset.u;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setMaxBusinesses(preset.b);
                    setMaxBranches(preset.br);
                    setMaxUsers(preset.u);
                  }}
                  className={`rounded-xl border p-3.5 text-left transition-all ${
                    active
                      ? "border-[#07865e] bg-[#eaf6ef]/70 shadow-xs"
                      : "border-[#e3ece7] bg-white hover:border-[#c4d6cc]"
                  }`}
                >
                  <p className="text-xs font-bold text-[#16261e]">{preset.label}</p>
                  <p className="mt-0.5 text-[11px] text-[#6b7d73]">{preset.sub}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Max businesses
              </label>
              <Input
                type="number"
                min="1"
                placeholder="Unlimited"
                value={maxBusinesses}
                onChange={(e) => setMaxBusinesses(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Max branches
              </label>
              <Input
                type="number"
                min="1"
                placeholder="Unlimited"
                value={maxBranches}
                onChange={(e) => setMaxBranches(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">
                Max users
              </label>
              <Input
                type="number"
                min="1"
                placeholder="Unlimited"
                value={maxUsers}
                onChange={(e) => setMaxUsers(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
          </div>
        </Card>

        {/* Card 3: Collapsible Businesses & Branch Tag-Chips */}
        <Card className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#6b7d73]">
                3. Initial Businesses &amp; Branches (Optional)
              </h2>
              <p className="mt-0.5 text-xs text-[#6b7d73]">
                Add businesses and type branch names as compact tags. Completed rows collapse automatically.
              </p>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#16261e]">
              <input
                type="checkbox"
                checked={setupStructure}
                onChange={(e) => setSetupStructure(e.target.checked)}
                className="h-4 w-4 accent-[#07865e]"
              />
              Provision now
            </label>
          </div>

          {setupStructure && (
            <div className="space-y-2.5">
              {businesses.map((biz, bIdx) => {
                const isExpanded = expandedIndex === bIdx;
                return (
                  <div
                    key={bIdx}
                    className="overflow-hidden rounded-xl border border-[#e3ece7] bg-white"
                  >
                    {/* Collapsible Row Header */}
                    <div
                      onClick={() => setExpandedIndex(isExpanded ? -1 : bIdx)}
                      className="flex cursor-pointer items-center justify-between gap-3 bg-[#f8fbf9] px-4 py-3 transition-colors hover:bg-[#f1f6f3]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-[#5c6f64]" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-[#5c6f64]" />
                        )}
                        <Building2 className="h-4 w-4 shrink-0 text-[#07865e]" />
                        <span className="truncate text-xs font-bold text-[#16261e]">
                          {biz.name.trim() || `Business ${bIdx + 1} (untitled)`}
                        </span>
                        <span className="rounded-full bg-[#eaf6ef] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#056b4b]">
                          {biz.branches.length} {biz.branches.length === 1 ? "branch" : "branches"}
                        </span>
                      </div>
                      {businesses.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setBusinesses((prev) => prev.filter((_, i) => i !== bIdx));
                            setExpandedIndex(0);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#a32035] hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      )}
                    </div>

                    {/* Expanded Editor */}
                    {isExpanded && (
                      <div className="space-y-3 border-t border-[#eef3f0] p-4">
                        <div>
                          <label className="mb-1.5 block text-[11px] font-semibold text-[#5c6f64]">
                            Business Name
                          </label>
                          <Input
                            value={biz.name}
                            onChange={(e) =>
                              setBusinesses((prev) =>
                                prev.map((item, i) =>
                                  i === bIdx ? { ...item, name: e.target.value } : item,
                                ),
                              )
                            }
                            placeholder="e.g. Serendib Retail (Pvt) Ltd"
                          />
                        </div>

                        <div>
                          <label className="mb-1.5 block text-[11px] font-semibold text-[#5c6f64]">
                            Branches / Locations{" "}
                            <span className="font-normal text-[#829089]">
                              (press Enter or paste comma-separated)
                            </span>
                          </label>
                          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#dce6e0] bg-white p-2 focus-within:border-[#07865e]">
                            {biz.branches.map((br, brIdx) => (
                              <span
                                key={brIdx}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#eaf6ef] px-2.5 py-1 text-xs font-semibold text-[#056b4b]"
                              >
                                {br}
                                <button
                                  type="button"
                                  onClick={() => removeBranch(bIdx, brIdx)}
                                  className="rounded p-0.5 hover:bg-[#07865e]/15"
                                  aria-label={`Remove ${br}`}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}
                            <input
                              type="text"
                              value={biz.branchInput}
                              onChange={(e) =>
                                setBusinesses((prev) =>
                                  prev.map((item, i) =>
                                    i === bIdx ? { ...item, branchInput: e.target.value } : item,
                                  ),
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === ",") {
                                  e.preventDefault();
                                  addBranchesFromInput(bIdx, biz.branchInput);
                                }
                              }}
                              onBlur={() => {
                                if (biz.branchInput.trim()) {
                                  addBranchesFromInput(bIdx, biz.branchInput);
                                }
                              }}
                              placeholder="Type branch name & press Enter..."
                              className="min-w-[180px] flex-1 border-0 bg-transparent px-1.5 py-1 text-xs text-[#16261e] outline-none placeholder:text-[#829089]"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const nextIdx = businesses.length;
                  setBusinesses((prev) => [
                    ...prev,
                    { name: "", branches: ["Main Branch"], branchInput: "" },
                  ]);
                  setExpandedIndex(nextIdx);
                }}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Add another business
              </Button>
            </div>
          )}
        </Card>

        {/* Sticky Bottom Action Bar */}
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dce6e0] bg-white/95 px-5 py-3.5 shadow-[0_8px_28px_rgba(22,38,30,0.08)] backdrop-blur-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5c6f64]">
            <span className="font-semibold text-[#16261e]">
              {companyName.trim() || "New Firm"}
            </span>
            <span>·</span>
            <span className="font-mono text-[11px]">
              Quotas: {maxBusinesses.trim() || "∞"} biz / {maxBranches.trim() || "∞"} br /{" "}
              {maxUsers.trim() || "∞"} users
            </span>
            {cleanBusinesses.length > 0 && (
              <>
                <span>·</span>
                <span className="rounded-full bg-[#eaf6ef] px-2 py-0.5 text-[11px] font-semibold text-[#056b4b]">
                  {cleanBusinesses.length} biz, {totalBranchesPlanned} br ready
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Link href="/admin/firms">
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </Link>
            <Button type="submit" variant="primary" disabled={createFirm.isPending}>
              {createFirm.isPending ? "Creating firm..." : "Create Firm"}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
