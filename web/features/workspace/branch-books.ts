import { toLocalDateInputValue } from "./dashboard-config";
import type { AuthUser } from "@/lib/api/types";
import type { CreateTransactionPayload, WorkspaceBookItem } from "@/lib/api/workspace";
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
  return books.find((book) => book.value === value)?.value ?? "";
}

export function writableBooks(user: AuthUser | null, branchBooks?: WorkspaceBookItem[]) {
  const permissions = user?.permissions ?? [];
  const locked = selectedBook(user?.role);
  return books.filter(
    (book) =>
      (!locked || locked === book.value) &&
      (!branchBooks || branchBooks.some((b) => b.is_active && b.book_type === book.value)) &&
      (permissions.includes("journal:write") || permissions.includes(book.permission)),
  );
}

export function bookLabel(value: string) {
  return books.find((book) => book.value === value)?.label ?? value.replaceAll("_", " ");
}

// Normalize valid number-input notation as text. PostgreSQL stores numeric(15,2).
export function draftAmount(value: string) {
  const match = /^(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(value.trim());
  if (!match) return null;
  const [, whole = "", fraction, leadingFraction, exponent = "0"] = match;
  const digits = whole + (fraction ?? leadingFraction ?? "");
  const first = digits.search(/[1-9]/);
  if (first < 0) return null;
  const significant = digits.slice(first).replace(/0+$/, "");
  const point = whole.length + Number(exponent) - first;
  if (point > 13 || point < -1 || significant.length - point > 2) return null;
  const integer = point <= 0 ? "0" : significant.slice(0, point).padEnd(point, "0");
  const cents = (point < 0 ? "0" + significant : significant.slice(point)).padEnd(2, "0");
  return integer + "." + cents;
}

export function normalizePaymentAmount(value: string) {
  const normalized = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

// Rank the loaded decimal strings so DataTable's text comparator never orders money.
export function compareAmounts(a: string, b: string) {
  const parts = (s: string) => /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  const left = parts(a);
  const right = parts(b);
  if (!left || !right) return Number(Boolean(right)) - Number(Boolean(left));
  const sign = (m: RegExpExecArray) => (m[1] && /[1-9]/.test(m[0]) ? -1 : 1);
  if (sign(left) !== sign(right)) return sign(left) - sign(right);
  const x = left[2].replace(/^0+/, "");
  const y = right[2].replace(/^0+/, "");
  const fx = (left[3] ?? "").replace(/0+$/, "");
  const fy = (right[3] ?? "").replace(/0+$/, "");
  const compareDigits = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
  const result = x.length - y.length || compareDigits(x, y) || compareDigits(fx, fy);
  return result ? sign(left) * result : 0;
}

export function draftNoticeKey(user: AuthUser | null, book: Book | "") {
  return ["workspace", "draft-notice", user?.tenant_id, user?.id, book] as const;
}

export function financialValue(value?: string | null) {
  if (!value || !/^-?\d+(?:\.\d+)?$/.test(value)) return "Unavailable";
  const [whole, fraction = ""] = value.split(".");
  if (whole.length < 13 && fraction.length <= 2) return formatLKR(value);
  // Intl accepts decimal strings without a lossy conversion through Number.
  const format = new Intl.NumberFormat("en-LK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format as (value: string | number) => string;
  return "LKR " + format(value);
}

export function reportRange(period: string, today = new Date()) {
  const start = new Date(
    today.getFullYear(),
    period === "This year"
      ? 0
      : today.getMonth() - (period === "Last 12 months" ? 11 : period === "Last 6 months" ? 5 : 0),
    1,
  );
  return { from: toLocalDateInputValue(start), to: toLocalDateInputValue(today) };
}
