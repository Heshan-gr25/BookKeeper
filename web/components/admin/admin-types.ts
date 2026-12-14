import type { CSSProperties } from "react";

export type AdminTab = "overview" | "firms" | "users" | "subscriptions" | "audit" | "security";

export const ROLE_LABELS: Record<string, string> = {
  product_owner: "Product Owner",
  firm_admin: "Firm Admin",
  branch_admin: "Branch Admin",
  accountant: "Accountant",
  cashier: "Cashier",
  salesperson: "Salesperson",
  viewer: "Viewer",
};

export const PLAN_CATALOG = [
  { id: "starter" as const, label: "Starter", priceLKR: "5000", summary: "LKR 5,000 / mo · 1 branch" },
  { id: "professional" as const, label: "Professional", priceLKR: "15000", summary: "LKR 15,000 / mo · Multi-branch" },
  { id: "business" as const, label: "Business", priceLKR: "35000", summary: "LKR 35,000 / mo · Full accounting + approvals" },
  { id: "enterprise" as const, label: "Enterprise", priceLKR: "0", summary: "Custom LKR · Unlimited scale" },
];

export function formatRoleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ");
}

export function formatDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateShort(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatLKR(amount?: string | number): string {
  const num = typeof amount === "number" ? amount : Number(amount ?? 0);
  if (!Number.isFinite(num)) return "LKR 0.00";
  return `LKR ${num.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function getStatusPillStyle(status: string): CSSProperties {
  const normalized = status.toLowerCase();
  if (normalized === "active" || normalized === "success" || normalized === "ok") {
    return { background: "#eaf7f1", color: "#0b6e4f", border: "1px solid #ccebd9" };
  }
  if (normalized === "past_due" || normalized === "pending" || normalized === "warning") {
    return { background: "#fffbeb", color: "#b45309", border: "1px solid #fde68a" };
  }
  return { background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca" };
}

export const adminCardStyle: CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e4ebe7",
  borderRadius: 16,
  padding: 20,
  boxShadow: "0 1px 2px rgba(22, 38, 30, 0.03)",
};

export const adminInputStyle: CSSProperties = {
  height: 40,
  padding: "0 12px",
  borderRadius: 9,
  border: "1px solid #dce5e0",
  background: "#fbfcfb",
  fontSize: 13.5,
  color: "#16261e",
  outline: "none",
};

export const adminTableHeaderStyle: CSSProperties = {
  borderBottom: "1px solid #e8efeb",
  color: "#6b7d73",
  fontSize: 11.5,
  fontWeight: 600,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
};
