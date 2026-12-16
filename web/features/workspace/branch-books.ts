import { toLocalDateInputValue } from "./dashboard-config";
import type { AuthUser } from "@/lib/api/types";
import type { CreateTransactionPayload } from "@/lib/api/workspace";
import { formatLKR } from "../../components/admin/admin-types";

export type Book = CreateTransactionPayload["book_type"];
export const books = [
  { value: "cash", label: "Cash Book", permission: "cashbook:write", refPrefix: "CSH" },
  { value: "sales", label: "Sales Book", permission: "sales:write", refPrefix: "SLS" },
  { value: "petty_cash", label: "Petty Cash", permission: "pettycash:manage", refPrefix: "PTC" },
  { value: "bank", label: "Bank Book", permission: "bank:reconcile", refPrefix: "BNK" },
] as const;

export function selectedBook(role?: string, value?: string | null): Book | "" {
  if (role === "cashier") return "cash";
  if (role === "salesperson") return "sales";
  return books.find(book => book.value === value)?.value ?? "";
}

export function writableBooks(user: AuthUser | null) {
  const permissions = user?.permissions ?? [];
  const locked = selectedBook(user?.role);
  return books.filter(book => (!locked || book.value === locked) &&
    (permissions.includes("journal:write") || permissions.includes(book.permission)));
}

export function bookLabel(value: string) {
  return books.find(book => book.value === value)?.label ?? value.replaceAll("_", " ");
}

// Keep cents as text through input, preview and submission.
export function draftAmount(value: string) {
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) || !/[1-9]/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return (whole || "0").replace(/^0+(?=\d)/, "") + "." + fraction.padEnd(2, "0");
}

export function financialValue(value?: string | null) {
  if (!value || !/^-?\d+(?:\.\d+)?$/.test(value)) return "Unavailable";
  const [whole, fraction = ""] = value.split(".");
  if (whole.length < 13 && fraction.length <= 2) return formatLKR(value);
  // Intl accepts decimal strings without a lossy conversion through Number.
  const format = new Intl.NumberFormat("en-LK", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format as (value: string | number) => string;
  return "LKR " + format(value);
}

export function reportRange(period: string, today = new Date()) {
  const start = new Date(today.getFullYear(), period === "This year" ? 0 :
    today.getMonth() - (period === "Last 6 months" ? 5 : 0), 1);
  return { from: toLocalDateInputValue(start), to: toLocalDateInputValue(today) };
}
