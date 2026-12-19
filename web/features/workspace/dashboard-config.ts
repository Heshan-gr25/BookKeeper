import {
  Activity,
  ArrowDownRight,
  Banknote,
  BookOpen,
  Building2,
  CalendarDays,
  CreditCard,
  Eye,
  FileBarChart,
  FileText,
  LayoutDashboard,
  Megaphone,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { ApiRole } from "@/lib/api/types";
export type ActivityItem = {
  id: string;
  title: string;
  detail: string;
  category: string;
  date: string;
  amount: number;
  direction: "in" | "out" | "neutral";
  status: string;
  kind: "Invoice" | "Payment" | "Expense" | "Transfer" | "Journal";
};

export type ActionKind = "invoice" | "sale" | "expense";
export type WorkflowAction =
  | "cash-receipt"
  | "cash-payment"
  | "cash-sale"
  | "bank-deposit"
  | "bank-withdrawal"
  | "petty-transfer"
  | "credit-sale"
  | "sales-return"
  | "journal-entry"
  | "reverse-entry"
  | "adjustment-entry"
  | "chart-account"
  | "opening-import"
  | "bank-transaction"
  | "petty-allocation"
  | "petty-expense"
  | "petty-replenishment"
  | "petty-verify"
  | "cash-count"
  | "invoice-payment"
  | "customer-create"
  | "customer-edit"
  | "customer-import"
  | "supplier-create"
  | "supplier-edit"
  | "supplier-import"
  | "bill-create"
  | "bill-payment"
  | "user-invite"
  | "firm-create"
  | "business-create"
  | "branch-create"
  | "subscription-payment"
  | "subscription-verify"
  | "subscription-plan"
  | "period-close"
  | "settings-save";

export type WorkflowFieldType = "text" | "email" | "number" | "date" | "select" | "textarea" | "file";
export type WorkflowField = {
  key: string;
  label: string;
  type?: WorkflowFieldType;
  required?: boolean;
  options?: string[];
  placeholder?: string;
  step?: string;
  accept?: string;
};
export type WorkflowSpec = {
  title: string;
  targetPage: string;
  status: string;
  fields: WorkflowField[];
  activityKind?: ActivityItem["kind"];
  direction?: ActivityItem["direction"];
};

export const userRoles = [
  "Product Owner",
  "Firm Administrator",
  "Business Owner",
  "Branch Admin",
  "Accountant",
  "Cashier",
  "Salesperson",
  "Viewer",
] as const;

export type UserRole = (typeof userRoles)[number];
export type NavigationSection = { title: string; items: { label: string; icon: LucideIcon }[] };

export function toLocalDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDashboardDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date).toUpperCase();
}

export function parseReportDate(value: string) {
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (isoDate) return new Date(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]));

  const localizedDate = /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/.exec(value.trim());
  if (localizedDate) {
    const month = new Date(`${localizedDate[2]} 1, 2000`).getMonth();
    if (!Number.isNaN(month)) return new Date(Number(localizedDate[3]), month, Number(localizedDate[1]));
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getReportDateRange(period: string, today: Date, fromDate: string, toDate: string) {
  if (period === "Last month") {
    return [new Date(today.getFullYear(), today.getMonth() - 1, 1), new Date(today.getFullYear(), today.getMonth(), 1)] as const;
  }
  if (period === "This quarter") {
    const quarterStartMonth = Math.floor(today.getMonth() / 3) * 3;
    return [new Date(today.getFullYear(), quarterStartMonth, 1), new Date(today.getFullYear(), quarterStartMonth + 3, 1)] as const;
  }
  if (period === "This year") {
    return [new Date(today.getFullYear(), 0, 1), new Date(today.getFullYear() + 1, 0, 1)] as const;
  }
  if (period === "Custom dates") {
    const start = parseReportDate(fromDate);
    const lastDay = parseReportDate(toDate);
    return [start ?? new Date(NaN), lastDay ? new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1) : new Date(NaN)] as const;
  }
  return [new Date(today.getFullYear(), today.getMonth(), 1), new Date(today.getFullYear(), today.getMonth() + 1, 1)] as const;
}

export const roleProfiles: Record<UserRole, {
  name: string;
  title: string;
  scope: string;
  description: string;
  icon: LucideIcon;
  initials: string;
  workspace: string;
}> = {
  "Product Owner": {
    name: "Product Owner",
    title: "Product owner",
    scope: "Platform-wide access",
    description: "Manage firms, users and platform health.",
    icon: ShieldCheck,
    initials: "PO",
    workspace: "Book-Keeper platform",
  },
  "Firm Administrator": {
    name: "Firm Administrator",
    title: "Firm administrator",
    scope: "All businesses and branches",
    description: "Oversee your firm, branches and subscriptions.",
    icon: Building2,
    initials: "FA",
    workspace: "Firm workspace",
  },
  "Business Owner": {
    name: "Business Owner",
    title: "Business owner",
    scope: "Your business and its branches",
    description: "Manage branches, users and journal approvals.",
    icon: Building2,
    initials: "BO",
    workspace: "Business workspace",
  },
  "Branch Admin": {
    name: "Branch Admin",
    title: "Branch administrator",
    scope: "Branch workspace",
    description: "Manage every accounting workflow in your branch.",
    icon: LayoutDashboard,
    initials: "BA",
    workspace: "Branch workspace",
  },
  Accountant: {
    name: "Accountant",
    title: "Accountant",
    scope: "Branch workspace",
    description: "Work with journals, reconciliations and reports.",
    icon: BookOpen,
    initials: "AC",
    workspace: "Branch workspace",
  },
  Cashier: {
    name: "Cashier",
    title: "Cashier",
    scope: "Cash book",
    description: "Record cash receipts and payments, and check closing.",
    icon: Wallet,
    initials: "CA",
    workspace: "Branch workspace",
  },
  Salesperson: {
    name: "Salesperson",
    title: "Salesperson",
    scope: "Sales",
    description: "Create invoices and follow up on customer payments.",
    icon: ShoppingBag,
    initials: "SP",
    workspace: "Branch workspace",
  },
  Viewer: {
    name: "Viewer",
    title: "Viewer",
    scope: "Read-only",
    description: "Review balances, statements and financial reports.",
    icon: Eye,
    initials: "VW",
    workspace: "Branch workspace",
  },
};

export const branchAdminNavigation: NavigationSection[] = [
  {
    title: "Workspace",
    items: [{ label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Accounting",
    items: [
      { label: "Transactions", icon: Wallet },
      { label: "Journal entries", icon: BookOpen },
      { label: "Approval queue", icon: ShieldCheck },
      { label: "Chart of accounts", icon: Activity },
      { label: "Bank reconciliation", icon: Building2 },
    ],
  },
  {
    title: "Business",
    items: [
      { label: "Invoices", icon: FileText }, {label:"Customer cheques",icon:FileText},
      { label: "Customers", icon: UsersRound },
      { label: "Suppliers", icon: UsersRound },
      { label: "Customer statements", icon: FileText },
      { label: "Supplier statements", icon: FileText },
      { label: "Bills & expenses", icon: ShoppingBag },
    ],
  },
  {
    title: "Insights",
    items: [{ label: "Reports", icon: FileBarChart }, { label: "Daily summary", icon: CalendarDays }],
  },
  {
    title: "Administration",
    items: [
      { label: "Users", icon: UsersRound },
      { label: "Role capabilities", icon: ShieldCheck },
      { label: "Audit log", icon: ShieldCheck },
      { label: "Month-end close", icon: CalendarDays },
      { label: "Announcements", icon: Megaphone },
      { label: "Branch settings", icon: Settings2 },
    ],
  },
];

export const roleNavigation: Record<UserRole, NavigationSection[]> = {
  "Product Owner": [
    { title: "Platform", items: [{ label: "Dashboard", icon: LayoutDashboard }, { label: "Firms", icon: Building2 }, { label: "Businesses", icon: Building2 }, { label: "Branches", icon: Wallet }, { label: "System users", icon: UsersRound }] },
    { title: "Operations", items: [{ label: "Approval queue", icon: ShieldCheck }, { label: "Subscriptions", icon: CreditCard }, { label: "Subscription plans", icon: Settings2 }, { label: "Reports", icon: FileBarChart }, { label: "Audit log", icon: ShieldCheck }] },
  ],
  "Firm Administrator": [
    { title: "Firm", items: [{ label: "Dashboard", icon: LayoutDashboard }, { label: "Businesses", icon: Building2 }, { label: "Branches", icon: Wallet }, { label: "Users", icon: UsersRound }] },
    { title: "Operations", items: [{ label: "Subscriptions", icon: CreditCard }, { label: "Reports", icon: FileBarChart }, { label: "Audit log", icon: ShieldCheck }, { label: "Announcements", icon: Megaphone }, { label: "Firm settings", icon: Settings2 }] },
  ],
  "Business Owner": [
    { title: "Business", items: [
      { label: "Dashboard", icon: LayoutDashboard },
      { label: "Branches", icon: Wallet },
      { label: "Users", icon: UsersRound },
    ] },
    { title: "Operations", items: [
      { label: "Approval queue", icon: ShieldCheck },
      { label: "Reports", icon: FileBarChart },
      { label: "Audit log", icon: ShieldCheck },
      { label: "Announcements", icon: Megaphone },
      { label: "Business settings", icon: Settings2 },
    ] },
  ],
  "Branch Admin": branchAdminNavigation,
  Accountant: [
    { title: "Workspace", items: [{ label: "Dashboard", icon: LayoutDashboard }] },
    { title: "Accounting", items: [{ label: "Transactions", icon: Wallet }, { label: "Journal entries", icon: BookOpen }, { label: "Approval queue", icon: ShieldCheck }, { label: "Chart of accounts", icon: Activity }, { label: "Bank reconciliation", icon: Building2 }] },
    { title: "Business", items: [{ label: "Invoices", icon: FileText }, {label:"Customer cheques",icon:FileText}, { label: "Customers", icon: UsersRound }, { label: "Suppliers", icon: UsersRound }, { label: "Customer statements", icon: FileText }, { label: "Supplier statements", icon: FileText }, { label: "Bills & expenses", icon: ShoppingBag }] },
    { title: "Insights", items: [{ label: "Reports", icon: FileBarChart }, { label: "Daily summary", icon: CalendarDays }, { label: "Month-end close", icon: CalendarDays }] },
  ],
  Cashier: [
    { title: "Workspace", items: [{ label: "Dashboard", icon: LayoutDashboard }] },
    { title: "Cash operations", items: [{ label: "Cash book", icon: Wallet }, { label: "Petty cash", icon: Banknote }, { label: "Bank book", icon: Building2 }, { label: "Daily summary", icon: CalendarDays }] },
    { title: "Counter sales", items: [{ label: "Sales journal", icon: BookOpen }, { label: "Customers", icon: UsersRound }, { label: "Invoices", icon: FileText }, {label:"Customer cheques",icon:FileText}] },
  ],
  Salesperson: [
    { title: "Workspace", items: [{ label: "Dashboard", icon: LayoutDashboard }] },
    { title: "Sales", items: [{ label: "Sales journal", icon: BookOpen }, { label: "Invoices", icon: FileText }, {label:"Customer cheques",icon:FileText}, { label: "Customers", icon: UsersRound }, { label: "Cash book", icon: Wallet }, { label: "Customer statements", icon: FileText }] },
  ],
  Viewer: [
    { title: "Workspace", items: [{ label: "Dashboard", icon: LayoutDashboard }] },
    { title: "Books & records", items: [{ label: "Transactions", icon: Wallet }, { label: "Chart of accounts", icon: Activity }, { label: "Invoices", icon: FileText }, {label:"Customer cheques",icon:FileText}, { label: "Customers", icon: UsersRound }, { label: "Suppliers", icon: UsersRound }, { label: "Customer statements", icon: FileText }, { label: "Supplier statements", icon: FileText }, { label: "Bills & expenses", icon: ShoppingBag }] },
    { title: "Insights", items: [{ label: "Reports", icon: FileBarChart }, { label: "Daily summary", icon: CalendarDays }] },
  ],
};

export const initialActivity: ActivityItem[] = [];

export const defaultAccounts: Array<{ name: string; number: string; balance: number; tone: string; icon: LucideIcon }> = [];

export interface CashFlowRecord {
  date: string;
  amount: string;
}

export interface CashFlowChartPoint {
  label: string;
  incomeCents: number;
  expensesCents: number;
}

export interface CashFlowChartData {
  points: CashFlowChartPoint[];
  incomeTotalCents: number | null;
  expensesTotalCents: number | null;
  scaleMaximumCents: number;
}

const pettyCashExpenseCategories = new Set([
  "Transport",
  "Staff welfare",
  "Office supplies",
  "Refreshments",
  "Other",
]);

export function getCashFlowExpenseRecords(
  billRows: readonly string[][],
  pettyCashRows: readonly string[][],
  previewExpenses: readonly CashFlowRecord[],
): CashFlowRecord[] {
  return [
    ...billRows.map((row) => ({ date: row[2] ?? "", amount: row[4] ?? "" })),
    ...pettyCashRows
      .filter((row) => pettyCashExpenseCategories.has(row[2]?.trim() ?? ""))
      .map((row) => ({ date: row[0] ?? "", amount: row[4] ?? "" })),
    ...previewExpenses,
  ];
}

export function buildCashFlowChartData(
  period: string,
  incomeRecords: readonly CashFlowRecord[],
  expenseRecords: readonly CashFlowRecord[],
  today = new Date(),
): CashFlowChartData {
  const year = today.getFullYear();
  const month = today.getMonth();
  const buckets: Array<{ key: string; label: string }> = [];
  const monthLabels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  if (period === "This month") {
    const weekCount = Math.ceil(new Date(year, month + 1, 0).getDate() / 7);
    for (let week = 0; week < weekCount; week += 1) {
      const startDay = week * 7 + 1;
      const endDay = Math.min(startDay + 6, new Date(year, month + 1, 0).getDate());
      buckets.push({ key: `week:${year}-${month}:${week}`, label: `${startDay}-${endDay}` });
    }
  } else {
    const firstMonth = period === "This year" ? 0 : month - 5;
    const monthCount = period === "This year" ? 12 : 6;
    for (let offset = 0; offset < monthCount; offset += 1) {
      const date = new Date(year, firstMonth + offset, 1);
      buckets.push({
        key: `month:${date.getFullYear()}-${date.getMonth()}`,
        label: monthLabels[date.getMonth()],
      });
    }
  }

  const pointsByKey = new Map(buckets.map(({ key, label }) => [
    key,
    { label, incomeCents: 0, expensesCents: 0 },
  ]));

  function addRecords(records: readonly CashFlowRecord[], series: "incomeCents" | "expensesCents") {
    let hasData = false;
    for (const record of records) {
      const date = parseCashFlowDate(record.date);
      const amountCents = parseCashFlowAmount(record.amount);
      if (!date || amountCents === null) continue;

      const key = period === "This month"
        ? `week:${date.getFullYear()}-${date.getMonth()}:${Math.floor((date.getDate() - 1) / 7)}`
        : `month:${date.getFullYear()}-${date.getMonth()}`;
      const point = pointsByKey.get(key);
      if (point) {
        point[series] += amountCents;
        hasData = true;
      }
    }
    return hasData;
  }

  const incomeHasData = addRecords(incomeRecords, "incomeCents");
  const expensesHaveData = addRecords(expenseRecords, "expensesCents");

  const points = Array.from(pointsByKey.values());
  const incomeTotalCents = incomeHasData
    ? points.reduce((total, point) => total + point.incomeCents, 0)
    : null;
  const expensesTotalCents = expensesHaveData
    ? points.reduce((total, point) => total + point.expensesCents, 0)
    : null;
  const maximumPointCents = Math.max(
    0,
    ...points.map((point) => Math.max(point.incomeCents, point.expensesCents)),
  );
  const scaleStepCents = 50_000_000;

  return {
    points,
    incomeTotalCents,
    expensesTotalCents,
    scaleMaximumCents: Math.max(
      200_000_000,
      Math.ceil(maximumPointCents / scaleStepCents) * scaleStepCents,
    ),
  };
}

function parseCashFlowDate(value: string): Date | null {
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (isoDate) {
    const year = Number(isoDate[1]);
    const month = Number(isoDate[2]);
    const day = Number(isoDate[3]);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
      ? date
      : null;
  }

  const date = parseReportDate(value);
  return date && Number.isFinite(date.getTime()) ? date : null;
}

function parseCashFlowAmount(value: string): number | null {
  const normalizedAmount = value.replace(/[^\d.-]/g, "");
  if (!normalizedAmount) return null;
  const amount = Number(normalizedAmount);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}

export const pageDescriptions: Record<string, string> = {
  "Journal entries": "Review drafts, approvals and posted entries for this branch.",
  "Approval queue": "Approve pending journal entries and track pending account decisions.",
  "Chart of accounts": "Keep your branch accounts organized and easy to reconcile.",
  "Bank reconciliation": "Match imported statement activity against your bank book.",
  Invoices: "Create invoices and keep track of what customers owe.",
  Customers: "Manage customer details, balances and recent activity.",
  Suppliers: "Manage supplier details, bills, balances and statements.",
  "Bills & expenses": "Track supplier bills and day-to-day branch expenses.",
  "Petty cash": "Review petty cash movements, allocations and remaining balance.",
  Reports: "See the reports that help you understand your branch performance.",
  Firms: "Monitor firms, access status and platform onboarding.",
  "System users": "Review platform users and their account status.",
  Businesses: "Manage the businesses included in your firm.",
  Branches: "Review branch activity and subscription health.",
  Users: "Review branch team members and assigned roles.",
  Subscriptions: "Track branch plans, renewals and payment status.",
  "Subscription plans": "Review the monthly and annual plans available to branches.",
  "Audit log": "Review audit events within your authorized organization scope.",
  "Cash book": "Review permitted cash receipts, payments and closing balance.",
  "Daily summary": "Check today’s cash totals and closing status.",
  "Sales journal": "Review sales activity, invoices and customer payments.",
  "Sales reports": "Follow sales totals and customer balances for this branch.",
  "Sales returns": "Review returns and credit notes linked to customer invoices.",
  "Customer statements": "Review customer balances and transaction histories.",
  "Supplier statements": "Review supplier bills, payments and closing balances.",
  "Bank book": "Review bank balances and recorded account activity.",
  "Month-end close": "Complete the branch reconciliation and period-close checklist.",
  "Branch settings": "Manage branch profile, invoice numbering and reporting preferences.",
  "Firm settings": "Manage firm profile and default reporting preferences.",
};

export const moduleRows: Record<string, { columns: string[]; rows: string[][] }> = {
  "Journal entries": { columns: ["Reference", "Description", "Date", "State", "Amount"], rows: [] },
  "Approval queue": { columns: ["Reference", "Description", "Submitted", "Decision", "Amount"], rows: [] },
  "Chart of accounts": { columns: ["Code", "Account", "Type", "Balance", "Status"], rows: [] },
  Invoices: { columns: ["Invoice", "Customer", "Issued", "Due date", "Status", "Total", "Paid", "Outstanding"], rows: [] },
  Customers: { columns: ["Customer", "Contact", "Open invoices", "Outstanding", "Credit limit", "Status"], rows: [] },
  Suppliers: { columns: ["Supplier", "Contact", "Open bills", "Outstanding", "Status"], rows: [] },
  "Bills & expenses": { columns: ["Supplier", "Category", "Date", "Status", "Amount", "Paid", "Outstanding"], rows: [] },
  "Petty cash": { columns: ["Date", "Description", "Category", "Recorded by", "Amount", "Status"], rows: [] },
  Firms: { columns: ["Firm", "Businesses", "Branches", "Status"], rows: [] },
  "System users": { columns: ["User", "Role", "Firm", "Status"], rows: [] },
  Businesses: { columns: ["Business", "Code", "Branches", "Status"], rows: [] },
  Branches: { columns: ["Branch", "Business", "Subscription", "Status"], rows: [] },
  Users: { columns: ["User", "Role", "Assigned branch", "Status"], rows: [] },
  Subscriptions: { columns: ["Branch", "Plan", "Renewal date", "Status"], rows: [] },
  "Subscription plans": { columns: ["Plan", "Billing interval", "Price per branch", "Status"], rows: [] },
  "Audit log": { columns: ["Date", "Event", "Actor", "Scope", "Status"], rows: [] },
  "Cash book": { columns: ["Date", "Description", "Entry type", "Status", "Amount"], rows: [] },
  "Daily summary": { columns: ["Measure", "Today", "Status"], rows: [] },
  "Sales journal": { columns: ["Reference", "Customer", "Date", "Status", "Amount"], rows: [] },
  "Sales reports": { columns: ["Period", "Invoices", "Collected", "Outstanding"], rows: [] },
  "Sales returns": { columns: ["Credit note", "Customer", "Date", "Reason", "Status", "Amount"], rows: [] },
  "Customer statements": { columns: ["Customer", "Opening balance", "Invoices", "Payments", "Closing balance"], rows: [] },
  "Supplier statements": { columns: ["Supplier", "Opening balance", "Bills", "Payments", "Closing balance"], rows: [] },
  "Bank book": { columns: ["Account", "Reference", "Date", "Status", "Amount"], rows: [] },
  "Month-end close": { columns: ["Checklist item", "Owner", "Status", "Details"], rows: [] },
  "Branch settings": { columns: ["Setting", "Current value", "Description"], rows: [] },
  "Firm settings": { columns: ["Setting", "Current value", "Description"], rows: [] },
};

export const reportCatalog = [
  { title: "Daily transaction report", desc: "Chronological transactions and their posting status.", icon: FileText, source: "Journal entries" },
  { title: "Cash book report", desc: "Receipts, payments, deposits and closing cash.", icon: Wallet, source: "Cash book" },
  { title: "Sales journal report", desc: "Cash and credit sales, returns and customer balances.", icon: BookOpen, source: "Sales journal" },
  { title: "Petty cash report", desc: "Fund allocations, expenses and replenishments.", icon: CreditCard, source: "Petty cash" },
  { title: "Bank book report", desc: "Deposits, withdrawals and bank balances.", icon: Building2, source: "Bank book" },
  { title: "General ledger", desc: "Posted activity grouped by account.", icon: BookOpen, source: "Journal entries" },
  { title: "Trial balance", desc: "Debit and credit balances across accounts.", icon: Activity, source: "Chart of accounts" },
  { title: "Profit & loss", desc: "Income and expenses over the selected period.", icon: Activity, source: "Sales reports" },
  { title: "Balance sheet", desc: "Assets, liabilities and equity at a point in time.", icon: Building2, source: "Chart of accounts" },
  { title: "Cash flow statement", desc: "Cash movements from operating, investing and financing.", icon: Banknote, source: "Cash book" },
  { title: "Customer statement", desc: "Opening balance, invoices, payments and closing balance.", icon: UsersRound, source: "Customer statements" },
  { title: "Supplier statement", desc: "Bills, payments and outstanding supplier balance.", icon: UsersRound, source: "Supplier statements" },
  { title: "Accounts receivable", desc: "Open, part-paid and overdue customer invoices.", icon: FileText, source: "Invoices" },
  { title: "Accounts payable", desc: "Supplier bills due, paid and overdue.", icon: ShoppingBag, source: "Bills & expenses" },
  { title: "Daily closing report", desc: "Physical cash count, expected balance and variance.", icon: CalendarDays, source: "Daily summary" },
];

export const workflowSpecs: Record<WorkflowAction, WorkflowSpec> = {
  "cash-receipt": {
    title: "Record cash receipt", targetPage: "Cash book", status: "Draft",
    activityKind: "Payment", direction: "in",
    fields: [
      { key: "date", label: "Transaction date", type: "date", required: true },
      { key: "customer", label: "Customer or source", required: true, placeholder: "e.g. Nimal Stores" },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Reference", placeholder: "Receipt reference" },
      { key: "description", label: "Description", type: "textarea", required: true },
    ],
  },
  "cash-payment": {
    title: "Record cash payment", targetPage: "Cash book", status: "Draft",
    activityKind: "Payment", direction: "out",
    fields: [
      { key: "date", label: "Payment date", type: "date", required: true },
      { key: "payee", label: "Payee", required: true },
      { key: "category", label: "Expense category", type: "select", required: true, options: ["Office expenses", "Utilities", "Transport", "Purchases", "Other"] },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "description", label: "Description", type: "textarea", required: true },
    ],
  },
  "cash-sale": {
    title: "Record cash sale", targetPage: "Sales journal", status: "Draft",
    activityKind: "Invoice", direction: "in",
    fields: [
      { key: "date", label: "Sale date", type: "date", required: true },
      { key: "customer", label: "Customer", required: true, placeholder: "Counter sale or customer name" },
      { key: "item", label: "Item or service", required: true },
      { key: "amount", label: "Total (LKR)", type: "number", required: true, step: "0.01" },
      { key: "paymentMethod", label: "Payment method", type: "select", required: true, options: ["Cash", "Bank transfer", "Card"] },
    ],
  },
  "bank-deposit": {
    title: "Record cash deposit", targetPage: "Cash book", status: "Draft",
    activityKind: "Transfer", direction: "out",
    fields: [
      { key: "date", label: "Deposit date", type: "date", required: true },
      { key: "account", label: "Bank account", type: "select", required: true, options: ["Commercial Bank · 4821", "Sampath Bank · 1904"] },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Deposit reference", required: true },
      { key: "description", label: "Description", type: "textarea" },
    ],
  },
  "bank-withdrawal": {
    title: "Record bank withdrawal", targetPage: "Cash book", status: "Draft",
    activityKind: "Transfer", direction: "in",
    fields: [
      { key: "date", label: "Withdrawal date", type: "date", required: true },
      { key: "account", label: "Bank account", type: "select", required: true, options: ["Commercial Bank · 4821", "Sampath Bank · 1904"] },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Withdrawal reference", required: true },
    ],
  },
  "petty-transfer": {
    title: "Transfer cash to petty fund", targetPage: "Cash book", status: "Draft",
    activityKind: "Transfer", direction: "out",
    fields: [
      { key: "date", label: "Transfer date", type: "date", required: true },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Reference" },
      { key: "description", label: "Description", type: "textarea" },
    ],
  },
  "credit-sale": {
    title: "Record credit sale", targetPage: "Sales journal", status: "Awaiting payment",
    activityKind: "Invoice", direction: "in",
    fields: [
      { key: "date", label: "Sale date", type: "date", required: true },
      { key: "customer", label: "Customer", required: true },
      { key: "invoice", label: "Invoice reference" },
      { key: "dueDate", label: "Payment due date", type: "date", required: true },
      { key: "amount", label: "Total (LKR)", type: "number", required: true, step: "0.01" },
      { key: "description", label: "Description", type: "textarea", required: true },
    ],
  },
  "sales-return": {
    title: "Create sales return / credit note", targetPage: "Sales returns", status: "Draft",
    activityKind: "Invoice", direction: "out",
    fields: [
      { key: "date", label: "Return date", type: "date", required: true },
      { key: "invoice", label: "Original invoice", required: true },
      { key: "customer", label: "Customer", required: true },
      { key: "reason", label: "Reason", type: "select", required: true, options: ["Returned goods", "Damaged goods", "Invoice correction", "Other"] },
      { key: "amount", label: "Credit amount (LKR)", type: "number", required: true, step: "0.01" },
    ],
  },
  "journal-entry": {
    title: "Create journal entry", targetPage: "Journal entries", status: "Draft",
    fields: [
      { key: "date", label: "Entry date", type: "date", required: true },
      { key: "description", label: "Description", type: "textarea", required: true },
      { key: "debitAccount", label: "Debit account", type: "select", required: true, options: ["Cash on hand", "Accounts receivable", "Office expenses", "Commercial Bank"] },
      { key: "creditAccount", label: "Credit account", type: "select", required: true, options: ["Sales income", "Cash on hand", "Accounts payable", "Commercial Bank"] },
      { key: "debit", label: "Debit (LKR)", type: "number", required: true, step: "0.01" },
      { key: "credit", label: "Credit (LKR)", type: "number", required: true, step: "0.01" },
    ],
  },
  "reverse-entry": {
    title: "Reverse posted entry", targetPage: "Journal entries", status: "Draft · reversing entry",
    fields: [
      { key: "originalEntry", label: "Posted entry reference", required: true },
      { key: "date", label: "Reversal date", type: "date", required: true },
      { key: "reason", label: "Reason for correction", type: "textarea", required: true },
      { key: "debitAccount", label: "Debit account", type: "select", required: true, options: ["Cash on hand", "Accounts receivable", "Office expenses", "Commercial Bank"] },
      { key: "creditAccount", label: "Credit account", type: "select", required: true, options: ["Sales income", "Cash on hand", "Accounts payable", "Commercial Bank"] },
      { key: "debit", label: "Debit (LKR)", type: "number", required: true, step: "0.01" },
      { key: "credit", label: "Credit (LKR)", type: "number", required: true, step: "0.01" },
    ],
  },
  "adjustment-entry": {
    title: "Create adjusting entry", targetPage: "Journal entries", status: "Draft",
    fields: [
      { key: "date", label: "Adjustment date", type: "date", required: true },
      { key: "description", label: "Adjustment reason", type: "textarea", required: true },
      { key: "debitAccount", label: "Debit account", type: "select", required: true, options: ["Cash on hand", "Accounts receivable", "Office expenses", "Commercial Bank"] },
      { key: "creditAccount", label: "Credit account", type: "select", required: true, options: ["Sales income", "Cash on hand", "Accounts payable", "Commercial Bank"] },
      { key: "debit", label: "Debit (LKR)", type: "number", required: true, step: "0.01" },
      { key: "credit", label: "Credit (LKR)", type: "number", required: true, step: "0.01" },
    ],
  },
  "chart-account": {
    title: "Add chart of accounts item", targetPage: "Chart of accounts", status: "Active",
    fields: [
      { key: "code", label: "Account code (1000–6999)", required: true },
      { key: "account", label: "Account name", required: true },
      { key: "type", label: "Account type", type: "select", required: true, options: ["Asset", "Liability", "Equity", "Revenue", "Expense"] },
      { key: "parent", label: "Parent account", type: "select", options: ["None", "Assets", "Liabilities", "Equity", "Income", "Expenses"] },
    ],
  },
  "opening-import": {
    title: "Import opening balances", targetPage: "Chart of accounts", status: "Imported for review",
    fields: [
      { key: "file", label: "Opening balances CSV", type: "file", required: true, accept: ".csv,text/csv" },
      { key: "period", label: "Opening date", type: "date", required: true },
    ],
  },
  "bank-transaction": {
    title: "Record bank transaction", targetPage: "Bank book", status: "Draft",
    activityKind: "Transfer", direction: "out",
    fields: [
      { key: "account", label: "Bank account", type: "select", required: true, options: ["Commercial Bank · 4821", "Sampath Bank · 1904"] },
      { key: "type", label: "Transaction type", type: "select", required: true, options: ["Deposit", "Withdrawal", "Transfer"] },
      { key: "date", label: "Transaction date", type: "date", required: true },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Reference", required: true },
      { key: "description", label: "Description", type: "textarea", required: true },
    ],
  },
  "petty-allocation": {
    title: "Allocate petty cash", targetPage: "Petty cash", status: "Draft",
    activityKind: "Transfer", direction: "out",
    fields: [
      { key: "date", label: "Allocation date", type: "date", required: true },
      { key: "source", label: "Source account", type: "select", required: true, options: ["Cash on hand", "Commercial Bank", "Sampath Bank"] },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Reference" },
    ],
  },
  "petty-expense": {
    title: "Record petty cash expense", targetPage: "Petty cash", status: "Draft",
    activityKind: "Expense", direction: "out",
    fields: [
      { key: "date", label: "Expense date", type: "date", required: true },
      { key: "category", label: "Category", type: "select", required: true, options: ["Transport", "Staff welfare", "Office supplies", "Refreshments", "Other"] },
      { key: "description", label: "Description", type: "textarea", required: true },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "receipt", label: "Receipt attachment (optional)", type: "file", accept: "image/*,.pdf" },
    ],
  },
  "petty-replenishment": {
    title: "Replenish petty cash", targetPage: "Petty cash", status: "Draft",
    activityKind: "Transfer", direction: "in",
    fields: [
      { key: "date", label: "Replenishment date", type: "date", required: true },
      { key: "source", label: "Source account", type: "select", required: true, options: ["Cash on hand", "Commercial Bank", "Sampath Bank"] },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Reference" },
    ],
  },
  "petty-verify": {
    title: "Verify petty cash fund", targetPage: "Petty cash", status: "Verified",
    fields: [
      { key: "date", label: "Verification date", type: "date", required: true },
      { key: "expected", label: "Expected fund balance (LKR)", type: "number", required: true, step: "0.01" },
      { key: "counted", label: "Physically counted cash (LKR)", type: "number", required: true, step: "0.01" },
      { key: "notes", label: "Variance explanation / notes", type: "textarea" },
    ],
  },
  "cash-count": {
    title: "Verify daily cash closing", targetPage: "Daily summary", status: "Completed",
    fields: [
      { key: "date", label: "Closing date", type: "date", required: true },
      { key: "expected", label: "Expected cash (LKR)", type: "number", required: true, step: "0.01" },
      { key: "counted", label: "Physically counted cash (LKR)", type: "number", required: true, step: "0.01" },
      { key: "notes", label: "Variance explanation / notes", type: "textarea" },
    ],
  },
  "invoice-payment": {
    title: "Record invoice payment", targetPage: "Cash book", status: "Payment recorded",
    activityKind: "Payment", direction: "in",
    fields: [
      { key: "invoice", label: "Invoice reference", required: true },
      { key: "date", label: "Payment date", type: "date", required: true },
      { key: "method", label: "Payment method", type: "select", required: true, options: ["Cash", "Bank transfer", "Card", "Other"] },
      { key: "amount", label: "Payment amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Payment reference" },
    ],
  },
  "customer-create": {
    title: "Add customer", targetPage: "Customers", status: "Active",
    fields: [
      { key: "customer", label: "Customer name", required: true },
      { key: "email", label: "Email address", type: "email" },
      { key: "phone", label: "Phone number" },
      { key: "address", label: "Address" },
      { key: "creditLimit", label: "Credit limit (LKR)", type: "number", step: "0.01" },
    ],
  },
  "customer-edit": {
    title: "Edit customer", targetPage: "Customers", status: "Active",
    fields: [
      { key: "customer", label: "Customer name", required: true },
      { key: "phone", label: "Contact details" },
      { key: "creditLimit", label: "Credit limit (LKR)", type: "number", required: true, step: "0.01" },
    ],
  },
  "customer-import": {
    title: "Import customers", targetPage: "Customers", status: "Imported for review",
    fields: [
      { key: "file", label: "Customer CSV", type: "file", required: true, accept: ".csv,text/csv" },
    ],
  },
  "supplier-create": {
    title: "Add supplier", targetPage: "Suppliers", status: "Active",
    fields: [
      { key: "supplier", label: "Supplier name", required: true },
      { key: "email", label: "Email address", type: "email" },
      { key: "phone", label: "Phone number" },
      { key: "address", label: "Address" },
    ],
  },
  "supplier-edit": {
    title: "Edit supplier", targetPage: "Suppliers", status: "Active",
    fields: [
      { key: "supplier", label: "Supplier name", required: true },
      { key: "phone", label: "Contact details" },
    ],
  },
  "supplier-import": {
    title: "Import suppliers", targetPage: "Suppliers", status: "Imported for review",
    fields: [
      { key: "file", label: "Supplier CSV", type: "file", required: true, accept: ".csv,text/csv" },
    ],
  },
  "bill-create": {
    title: "Record supplier bill", targetPage: "Bills & expenses", status: "For review",
    activityKind: "Expense", direction: "out",
    fields: [
      { key: "supplier", label: "Supplier", required: true },
      { key: "date", label: "Bill date", type: "date", required: true },
      { key: "dueDate", label: "Due date", type: "date", required: true },
      { key: "category", label: "Category", type: "select", required: true, options: ["Purchases", "Office expenses", "Utilities", "Other"] },
      { key: "amount", label: "Amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "description", label: "Description", type: "textarea", required: true },
    ],
  },
  "bill-payment": {
    title: "Record supplier payment", targetPage: "Cash book", status: "Draft",
    activityKind: "Payment", direction: "out",
    fields: [
      { key: "supplier", label: "Supplier", required: true },
      { key: "date", label: "Payment date", type: "date", required: true },
      { key: "method", label: "Payment method", type: "select", required: true, options: ["Cash", "Bank transfer"] },
      { key: "amount", label: "Payment amount (LKR)", type: "number", required: true, step: "0.01" },
      { key: "reference", label: "Payment reference" },
    ],
  },
  "user-invite": {
    title: "Invite a user", targetPage: "Users", status: "Invitation pending",
    fields: [
      { key: "name", label: "Full name", required: true },
      { key: "email", label: "Work email", type: "email", required: true },
      { key: "role", label: "Role", type: "select", required: true, options: ["Firm Administrator", "Branch Admin", "Accountant", "Cashier", "Salesperson", "Viewer"] },
      { key: "firm", label: "Assigned firm", type: "select", options: ["Serendib Holdings", "Lakeside Group"] },
      { key: "branch", label: "Assigned branch", type: "select", required: true, options: ["Colombo · Main", "Kandy · City", "Galle · Fort"] },
    ],
  },
  "firm-create": {
    title: "Create firm", targetPage: "Firms", status: "Active",
    fields: [
      { key: "firm", label: "Firm name", required: true },
      { key: "identifier", label: "Firm identifier", required: true },
      { key: "adminEmail", label: "Administrator email", type: "email", required: true },
    ],
  },
  "business-create": {
    title: "Create business", targetPage: "Businesses", status: "Active",
    fields: [{ key: "business", label: "Business name", required: true }],
  },
  "branch-create": {
    title: "Create branch", targetPage: "Branches", status: "Active",
    fields: [
      { key: "branch", label: "Branch name", required: true },
      { key: "business", label: "Parent business", type: "select", required: true },
    ],
  },
  "subscription-payment": {
    title: "Record branch subscription payment", targetPage: "Subscriptions", status: "Awaiting verification",
    fields: [
      { key: "branch", label: "Branch", type: "select", required: true },
      { key: "reference", label: "Bank transfer reference", required: true },
      { key: "amount", label: "Amount paid (LKR)", type: "number", required: true, step: "0.01" },
      { key: "months", label: "Months", type: "number", required: true, step: "1" },
      { key: "receipt", label: "Payment receipt", type: "file", required: true, accept: "image/*,.pdf" },
    ],
  },
  "subscription-verify": {
    title: "Review subscription payment", targetPage: "Subscriptions", status: "Active",
    fields: [
      { key: "branch", label: "Branch", type: "select", required: true, options: ["Colombo · Main", "Kandy · City", "Galle · Fort"] },
      { key: "reference", label: "Payment reference", required: true },
      { key: "decision", label: "Decision", type: "select", required: true, options: ["Verified", "Needs more information", "Rejected"] },
      { key: "notes", label: "Review notes", type: "textarea" },
    ],
  },
  "subscription-plan": {
    title: "Add subscription plan", targetPage: "Subscription plans", status: "Active",
    fields: [
      { key: "plan", label: "Plan name", required: true },
      { key: "interval", label: "Billing interval", type: "select", required: true, options: ["Monthly", "Annual"] },
      { key: "amount", label: "Price per branch (LKR)", type: "number", required: true, step: "0.01" },
    ],
  },
  "period-close": {
    title: "Close accounting period", targetPage: "Month-end close", status: "Completed",
    fields: [
      { key: "period", label: "Period to close", type: "select", required: true, options: ["November 2026", "December 2026"] },
      { key: "confirmation", label: "Type CLOSE to confirm", required: true },
      { key: "notes", label: "Close notes" },
    ],
  },
  "settings-save": {
    title: "Update workspace settings", targetPage: "Branch settings", status: "Updated",
    fields: [
      { key: "branch", label: "Branch display name", required: true },
      { key: "invoicePrefix", label: "Invoice number prefix", required: true },
      { key: "reportingPeriod", label: "Default reporting period", type: "select", required: true, options: ["Calendar month", "Financial year", "Custom"] },
      { key: "notifications", label: "Notification preference", type: "select", required: true, options: ["In-app and email", "In-app only", "Email only"] },
    ],
  },
};

export const pageActionDefinitions: Record<string, { label: string; action: WorkflowAction | ActionKind }[]> = {
  "Cash book": [
    { label: "Record receipt", action: "cash-receipt" },
    { label: "Record payment", action: "cash-payment" },
    { label: "Cash sale", action: "cash-sale" },
    { label: "Bank deposit", action: "bank-deposit" },
    { label: "Bank withdrawal", action: "bank-withdrawal" },
    { label: "Petty cash transfer", action: "petty-transfer" },
  ],
  "Sales journal": [
    { label: "Cash sale", action: "cash-sale" },
    { label: "Credit sale", action: "credit-sale" },
    { label: "Sales return", action: "sales-return" },
  ],
  "Journal entries": [
    { label: "Create journal entry", action: "journal-entry" },
    { label: "Reverse posted entry", action: "reverse-entry" },
    { label: "Adjustment entry", action: "adjustment-entry" },
  ],
  "Approval queue": [],
  "Chart of accounts": [
    { label: "Add account", action: "chart-account" },
    { label: "Import opening balances", action: "opening-import" },
  ],
  "Bank book": [{ label: "Record transaction", action: "bank-transaction" }],
  Invoices: [
    { label: "Create invoice", action: "invoice" },
    { label: "Record payment", action: "invoice-payment" },
  ],
  Customers: [
    { label: "Add customer", action: "customer-create" },
    { label: "Import CSV", action: "customer-import" },
  ],
  Suppliers: [
    { label: "Add supplier", action: "supplier-create" },
    { label: "Import CSV", action: "supplier-import" },
  ],
  "Bills & expenses": [
    { label: "Record bill", action: "bill-create" },
    { label: "Record expense", action: "expense" },
    { label: "Record payment", action: "bill-payment" },
  ],
  "Petty cash": [
    { label: "Allocate fund", action: "petty-allocation" },
    { label: "Record expense", action: "petty-expense" },
    { label: "Replenish fund", action: "petty-replenishment" },
    { label: "Verify fund", action: "petty-verify" },
  ],
  "Daily summary": [{ label: "Verify cash count", action: "cash-count" }],
  "Sales returns": [{ label: "Create credit note", action: "sales-return" }],
  Firms: [{ label: "Create firm", action: "firm-create" }],
  Businesses: [{ label: "Create business", action: "business-create" }],
  Branches: [{ label: "Create branch", action: "branch-create" }],
  Users: [],
  "System users": [{ label: "Invite user", action: "user-invite" }],
  Subscriptions: [
    { label: "Record payment", action: "subscription-payment" },
    { label: "Verify payment", action: "subscription-verify" },
  ],
  "Subscription plans": [{ label: "Add plan", action: "subscription-plan" }],
  "Month-end close": [{ label: "Close period", action: "period-close" }],
  "Branch settings": [{ label: "Edit settings", action: "settings-save" }],
  "Firm settings": [{ label: "Edit settings", action: "settings-save" }],
};

export const workflowRoles: Record<WorkflowAction, UserRole[]> = {
  "cash-receipt": ["Branch Admin", "Accountant", "Cashier"],
  "cash-payment": ["Branch Admin", "Accountant", "Cashier"],
  "cash-sale": ["Branch Admin", "Cashier"],
  "bank-deposit": ["Branch Admin", "Cashier"],
  "bank-withdrawal": ["Branch Admin", "Cashier"],
  "petty-transfer": ["Branch Admin", "Cashier"],
  "credit-sale": ["Branch Admin", "Accountant", "Salesperson"],
  "sales-return": ["Branch Admin", "Salesperson"],
  "journal-entry": ["Branch Admin", "Accountant"],
  "reverse-entry": ["Branch Admin", "Accountant"],
  "adjustment-entry": ["Branch Admin", "Accountant"],
  "chart-account": ["Branch Admin"],
  "opening-import": ["Branch Admin"],
  "bank-transaction": ["Branch Admin", "Accountant"],
  "petty-allocation": ["Branch Admin", "Accountant"],
  "petty-expense": ["Branch Admin", "Accountant"],
  "petty-replenishment": ["Branch Admin", "Accountant"],
  "petty-verify": ["Branch Admin", "Accountant"],
  "cash-count": ["Branch Admin", "Cashier", "Accountant"],
  "invoice-payment": ["Branch Admin", "Accountant", "Salesperson"],
  "customer-create": ["Branch Admin", "Salesperson"],
  "customer-edit": ["Branch Admin", "Salesperson"],
  "customer-import": ["Branch Admin", "Salesperson"],
  "supplier-create": ["Branch Admin"],
  "supplier-edit": ["Branch Admin"],
  "supplier-import": ["Branch Admin"],
  "bill-create": ["Branch Admin"],
  "bill-payment": ["Branch Admin"],
  "user-invite": ["Product Owner", "Firm Administrator", "Branch Admin"],
  "firm-create": ["Product Owner"],
  "business-create": ["Firm Administrator"],
  "branch-create": ["Firm Administrator", "Business Owner"],
  "subscription-payment": ["Firm Administrator"],
  "subscription-verify": ["Product Owner"],
  "subscription-plan": ["Product Owner"],
  "period-close": ["Branch Admin"],
  "settings-save": ["Branch Admin", "Firm Administrator"],
};

export function canUseAction(role: UserRole, action: WorkflowAction | ActionKind) {
  if (action === "invoice") return role === "Branch Admin" || role === "Salesperson";
  if (action === "sale") return role === "Branch Admin" || role === "Salesperson";
  if (action === "expense") return role === "Branch Admin";
  return workflowRoles[action].includes(role);
}

export function getPageActions(page: string, role: UserRole) {
  return (pageActionDefinitions[page] ?? []).filter(({ action }) => canUseAction(role, action));
}

export function rowActionText(page: string, row: string[], roleTitle: string) {
  if (page === "Approval queue") {
    if (row[3]?.toLowerCase().includes("pending")) return "Approve";
    return "View decision";
  }
  if (page === "Journal entries") {
    const state = row[3]?.toLowerCase() ?? "";
    if (state.includes("draft")) return "Submit for approval";
    if (state.includes("pending")) return "Approve";
    if (state.includes("approved") && ["Branch administrator", "Accountant"].includes(roleTitle)) return "Post";
    if (state.includes("draft") || state.includes("approved")) return "Cancel";
    return "View details";
  }
  if (page === "Month-end close") return row[2] === "Completed" ? "Complete" : "Mark complete";
  if (page === "Invoices") {
    const status = row[4]?.toLowerCase() ?? "";
    if (status === "draft") return "Send invoice";
    if (status !== "paid" && ["Branch administrator", "Accountant", "Salesperson", "Cashier"].includes(roleTitle)) return "Record payment";
    return "Print invoice";
  }
  if (page === "Bills & expenses" && row[3]?.toLowerCase() !== "paid" && roleTitle === "Branch administrator") return "Record payment";
  if (page === "Customers" && ["Branch administrator", "Salesperson"].includes(roleTitle)) return "Edit customer";
  if (page === "Suppliers" && roleTitle === "Branch administrator") return "Edit supplier";
  if (page === "Subscriptions" && roleTitle === "Product owner" && ["Review", "Awaiting verification", "Payment due"].includes(row[3])) return "Verify payment";
  if (page === "Subscriptions" && roleTitle === "Product owner" && row[3]?.toLowerCase().includes("expired")) return "Restore access";
  const canManageStatus = (page === "Businesses" || page === "Branches") && roleTitle === "Firm administrator"
    || page === "Branches" && roleTitle === "Business owner";
  if (canManageStatus && row[3]) return row[3].toLowerCase() === "active" ? "Deactivate" : "Activate";
  if (page === "Cash book" && roleTitle === "Cashier") {
    if (row[2]?.toLowerCase() === "receipt") return "Print receipt";
    if (row[2]?.toLowerCase() === "payment") return "View payment";
    return "View closing";
  }
  return "View details";
}

export function money(amount: number) {
  return new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    minimumFractionDigits: 2,
  }).format(amount);
}

export function mapApiRoleToUserRole(apiRole: ApiRole): UserRole {
  switch (apiRole) {
    case "product_owner":
      return "Product Owner";
    case "firm_admin":
      return "Firm Administrator";
    case "business_owner":
      return "Business Owner";
    case "branch_admin":
      return "Branch Admin";
    case "accountant":
      return "Accountant";
    case "cashier":
      return "Cashier";
    case "salesperson":
      return "Salesperson";
    case "viewer":
      return "Viewer";
    default:
      return "Viewer";
  }
}

export function initialsFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "BK";
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return local.slice(0, 2).toUpperCase() || "BK";
}

export const DASHBOARD_ROUTE_MAP: Record<string, string> = {
  Dashboard: "/",
  Transactions: "/transactions",
  "Approval queue": "/approvals",
  "Journal entries": "/journals",
  "Chart of accounts": "/accounts",
  "Bank reconciliation": "/reconciliation",
  "Cash book": "/transactions?book=cash",
  "Sales journal": "/transactions?book=sales",
  "Bank book": "/transactions?book=bank",
  "Petty cash": "/transactions?book=petty_cash",
  Invoices: "/invoices",
  "Customer cheques":"/cheques",
  Customers: "/customers",
  Suppliers: "/suppliers",
  "Customer statements": "/statements?tab=customers",
  "Supplier statements": "/statements?tab=suppliers",
  "Bills & expenses": "/bills",
  Reports: "/reports",
  "Daily summary": "/daily-close",
  "Month-end close": "/month-end-close",
  Subscriptions: "/subscriptions",
  "Role capabilities": "/permissions",
  Announcements: "/communications",
  "Branch settings": "/settings",
  "Business settings": "/settings",
  "Firm settings": "/settings",
};

const ROUTE_TO_LABEL_MAP: Record<string, string> = {
  "/": "Overview",
  "/approvals": "Approval queue",
  "/journals": "Journal entries",
  "/accounts": "Chart of accounts",
  "/reconciliation": "Bank reconciliation",
  "/invoices": "Invoices",
  "/cheques":"Customer cheques",
  "/customers": "Customers",
  "/suppliers": "Suppliers",
  "/statements": "Statements",
  "/bills": "Bills & expenses",
  "/transactions": "Transactions",
  "/reports": "Reports",
  "/daily-close": "Daily summary",
  "/month-end-close": "Month-end close",
  "/subscriptions": "Subscriptions",
  "/permissions": "Role capabilities",
  "/communications": "Announcements",
  "/settings": "Settings",
};

export function getRouteForNavLabel(label: string): string | null {
  return DASHBOARD_ROUTE_MAP[label] ?? null;
}

export function getHrefForNavLabel(label: string): string {
  const direct = DASHBOARD_ROUTE_MAP[label];
  if (direct) return direct;
  return `/?page=${encodeURIComponent(label)}`;
}

export function getNavLabelForPathname(pathname: string | null): string {
  if (!pathname || pathname === "/") return "Overview";
  if (pathname === "/cash-funding") return "Record business cash";
  for (const [route, label] of Object.entries(ROUTE_TO_LABEL_MAP)) {
    if (route !== "/" && pathname.startsWith(route)) {
      return label;
    }
  }
  return "Workspace";
}
