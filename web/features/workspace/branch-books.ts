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
  const explicit = books.find((book) => book.value === value)?.value;
  if (explicit) return explicit;
  if (role === "cashier") return "cash";
  if (role === "salesperson") return "sales";
  return "";
}

export function writableBooks(user: AuthUser | null, branchBooks?: WorkspaceBookItem[]) {
  const permissions = user?.permissions ?? [];
  const hasCounterAccess =
    permissions.includes("cashbook:write") || permissions.includes("invoices:payment");
  return books.filter(
    (book) =>
      (!branchBooks || branchBooks.some((b) => b.is_active && b.book_type === book.value)) &&
      (permissions.includes("journal:write") ||
        permissions.includes(book.permission) ||
        (book.value === "petty_cash" && permissions.includes("petty_cash:manage")) ||
        ((book.value === "cash" || book.value === "bank" || book.value === "sales") &&
          hasCounterAccess)),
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
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) return null;
  const [rawWhole, rawFraction = ""] = normalized.split(".");
  const whole = rawWhole || "0";
  return `${whole}.${rawFraction.padEnd(2, "0")}`;
}

function stripLeadingZeros(value: string) {
  return value.replace(/^0+(?=\d)/, "") || "0";
}

function addDecimalStrings(left: string, right: string) {
  let i = left.length - 1;
  let j = right.length - 1;
  let carry = 0;
  let result = "";
  while (i >= 0 || j >= 0 || carry) {
    const a = i >= 0 ? left.charCodeAt(i--) - 48 : 0;
    const b = j >= 0 ? right.charCodeAt(j--) - 48 : 0;
    const sum = a + b + carry;
    result = String(sum % 10) + result;
    carry = Math.floor(sum / 10);
  }
  return stripLeadingZeros(result);
}

function multiplyDecimalStrings(left: string, right: string) {
  if (left === "0" || right === "0") return "0";
  const result = new Array(left.length + right.length).fill(0);
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      const index = i + j + 1;
      const product =
        (left.charCodeAt(i) - 48) * (right.charCodeAt(j) - 48) +
        result[index];
      result[index] = product % 10;
      result[index - 1] += Math.floor(product / 10);
    }
  }
  return stripLeadingZeros(result.join("").replace(/^0+(?=\d)/, ""));
}

function compareDecimalStrings(left: string, right: string) {
  const a = stripLeadingZeros(left);
  const b = stripLeadingZeros(right);
  if (a.length !== b.length) return a.length - b.length;
  return a === b ? 0 : a < b ? -1 : 1;
}

export function centsAdd(left: string, right: string) {
  return addDecimalStrings(stripLeadingZeros(left), stripLeadingZeros(right));
}

export function centsMultiply(left: string, right: string) {
  return multiplyDecimalStrings(stripLeadingZeros(left), stripLeadingZeros(right));
}

export function centsCompare(left: string, right: string) {
  return compareDecimalStrings(left, right);
}

export function centsSubtract(left: string, right: string) {
  const comparison = centsCompare(left, right);
  if (comparison <= 0) return "0";
  let i = left.length - 1;
  let j = right.length - 1;
  let borrow = 0;
  let result = "";
  while (i >= 0) {
    let digit =
      left.charCodeAt(i--) -
      48 -
      borrow -
      (j >= 0 ? right.charCodeAt(j--) - 48 : 0);
    borrow = digit < 0 ? 1 : 0;
    if (digit < 0) digit += 10;
    result = String(digit) + result;
  }
  return stripLeadingZeros(result);
}

export function centsForTax(subtotalCents: string, taxBasisPoints: string) {
  const product = centsMultiply(subtotalCents, taxBasisPoints);
  if (product === "0") return "0";
  let quotient = "";
  let remainder = "0";
  for (let i = 0; i < product.length; i++) {
    const combined = stripLeadingZeros(remainder + product[i]);
    let digit = 0;
    let candidate = combined;
    while (compareDecimalStrings(candidate, "10000") >= 0) {
      candidate = centsSubtract(candidate, "10000");
      digit++;
    }
    quotient += String(digit);
    remainder = candidate;
  }
  quotient = stripLeadingZeros(quotient);
  if (compareDecimalStrings(remainder, "5000") >= 0) {
    quotient = centsAdd(quotient, "1");
  }
  return quotient;
}

export function decimalToCents(value: string | null): string {
  if (!value) return "0";
  const [whole, fraction = ""] = value.split(".");
  if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) return "0";
  return stripLeadingZeros(whole + (fraction + "00").slice(0, 2));
}

export function centsToDecimal(value: string): string {
  const cents = stripLeadingZeros(value);
  if (cents === "0") return "0.00";
  if (cents.length === 1) return `0.0${cents}`;
  if (cents.length === 2) return `0.${cents}`;
  return `${cents.slice(0, -2)}.${cents.slice(-2)}`;
}

export function taxPercentToBasisPoints(value: string): string | null {
  const normalized = value.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) return null;
  const [rawWhole, rawFraction = ""] = normalized.split(".");
  const whole = rawWhole || "0";
  const fraction = (rawFraction + "00").slice(0, 2);
  return stripLeadingZeros(`${whole}${fraction}`);
}

export function taxPercentDecimal(value: string): string | null {
  const basisPoints = taxPercentToBasisPoints(value);
  if (basisPoints === null) return null;
  if (basisPoints.length === 1) return `0.0${basisPoints}`;
  if (basisPoints.length === 2) return `0.${basisPoints}`;
  return `${basisPoints.slice(0, -2)}.${basisPoints.slice(-2)}`;
}

export type InvoiceDiscountType = "percent" | "amount";

export type InvoiceLineTotalsInput = {
  quantity: string;
  unit_price: string;
  tax_rate: string;
  discount_type: InvoiceDiscountType;
  discount_percent: string;
  discount_amount: string;
};

export type InvoiceDiscountInput = {
  discount_type: InvoiceDiscountType;
  discount_percent: string;
  discount_amount: string;
};

export type InvoiceTotalsResult = {
  subtotalCents: string;
  discountCents: string;
  taxCents: string;
  totalCents: string;
  lineDiscountCents: string[];
  lineNetCents: string[];
};

// Integer long division rounded half-up, matching decimal.Div(...).Round(2) in cents.
export function centsDivideRound(numerator: string, denominator: string): string {
  const divisor = stripLeadingZeros(denominator);
  if (divisor === "0") return "0";
  const dividend = stripLeadingZeros(numerator);
  let quotient = "";
  let remainder = "0";
  for (let i = 0; i < dividend.length; i++) {
    const combined = stripLeadingZeros(remainder + dividend[i]);
    let digit = 0;
    let candidate = combined;
    while (compareDecimalStrings(candidate, divisor) >= 0) {
      candidate = centsSubtract(candidate, divisor);
      digit++;
    }
    quotient += String(digit);
    remainder = candidate;
  }
  quotient = stripLeadingZeros(quotient);
  if (compareDecimalStrings(centsMultiply(remainder, "2"), divisor) >= 0) {
    quotient = centsAdd(quotient, "1");
  }
  return quotient;
}

// Mirror of service.resolveDiscount: a fixed amount is read straight from cents
// (never above the base), a percentage is applied to the base and rounded.
function resolveDiscountCents(
  input: { discount_type: InvoiceDiscountType; discount_percent: string; discount_amount: string },
  baseCents: string,
): string {
  if (centsCompare(baseCents, "0") <= 0) return "0";
  if (input.discount_type === "amount") {
    const amount = decimalToCents(input.discount_amount);
    return centsCompare(amount, baseCents) > 0 ? baseCents : amount;
  }
  const basisPoints = taxPercentToBasisPoints(input.discount_percent) ?? "0";
  return centsForTax(baseCents, basisPoints);
}

// Mirror of service.ComputeInvoiceTotals in integer cents: gross -> line discount ->
// netAfterLine -> S -> invoice discount -> proportional distribution (last line
// absorbs the residue) -> finalNet -> tax on the discounted net. Discounts may be
// entered as a percentage or a fixed LKR amount at either level.
export function computeInvoiceTotalsCents(
  lines: InvoiceLineTotalsInput[],
  invoiceDiscount: InvoiceDiscountInput,
): InvoiceTotalsResult {
  const gross = lines.map((l) => centsMultiply(decimalToCents(l.unit_price), /^\d+$/.test(l.quantity) ? l.quantity : "0"));
  const net = gross.map((g, i) => centsSubtract(g, resolveDiscountCents(lines[i], g)));
  const sum = net.reduce((acc, n) => centsAdd(acc, n), "0");
  const invoiceDisc = resolveDiscountCents(invoiceDiscount, sum);
  const shares = net.map(() => "0");
  if (centsCompare(invoiceDisc, "0") > 0 && centsCompare(sum, "0") > 0) {
    let assigned = "0";
    for (let i = 0; i < net.length; i++) {
      if (i === net.length - 1) {
        shares[i] = centsSubtract(invoiceDisc, assigned);
        break;
      }
      let share = centsDivideRound(centsMultiply(net[i], invoiceDisc), sum);
      if (centsCompare(share, net[i]) > 0) share = net[i];
      shares[i] = share;
      assigned = centsAdd(assigned, share);
    }
  }
  let subtotal = "0";
  let tax = "0";
  let discount = "0";
  const lineNet = lines.map(() => "0");
  const lineDiscount = lines.map((_, i) => {
    const finalNet = centsSubtract(net[i], shares[i]);
    const rateBp = taxPercentToBasisPoints(lines[i].tax_rate) ?? "0";
    subtotal = centsAdd(subtotal, finalNet);
    tax = centsAdd(tax, centsForTax(finalNet, rateBp));
    discount = centsAdd(discount, centsSubtract(gross[i], finalNet));
    lineNet[i] = finalNet;
    return centsSubtract(gross[i], finalNet);
  });
  return {
    subtotalCents: subtotal,
    discountCents: discount,
    taxCents: tax,
    totalCents: centsAdd(subtotal, tax),
    lineDiscountCents: lineDiscount,
    lineNetCents: lineNet,
  };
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
