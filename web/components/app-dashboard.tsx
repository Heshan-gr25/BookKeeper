"use client";

import {
  Activity,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  CircleHelp,
  CreditCard,
  Eye,
  FileBarChart,
  FileText,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  Menu,
  MoreHorizontal,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  UsersRound,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ApiStatusBadge } from "@/components/api-status-badge";
import {
  type ApiRole,
  type AuthTenant,
  type AuthTokensResponse,
  type AuthUser,
  clearStoredTokens,
  fetchCurrentUser,
  getStoredTokens,
  loginWithPassword,
  logoutSession,
  refreshAuthTokens,
  registerFirmAccount,
  requestPasswordReset,
  saveStoredTokens,
} from "@/lib/api/client";
import { getVatRatePercent } from "@/lib/config";

type ActivityItem = {
  id: string;
  title: string;
  detail: string;
  category: string;
  date: string;
  amount: number;
  direction: "in" | "out";
  status: string;
  kind: "Invoice" | "Payment" | "Expense" | "Transfer";
};

type ActionKind = "invoice" | "sale" | "expense";
type WorkflowAction =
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
  | "bank-statement-import"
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

type WorkflowFieldType = "text" | "email" | "number" | "date" | "select" | "textarea" | "file";
type WorkflowField = {
  key: string;
  label: string;
  type?: WorkflowFieldType;
  required?: boolean;
  options?: string[];
  placeholder?: string;
  step?: string;
  accept?: string;
};
type WorkflowSpec = {
  title: string;
  targetPage: string;
  status: string;
  fields: WorkflowField[];
  activityKind?: ActivityItem["kind"];
  direction?: ActivityItem["direction"];
};

const userRoles = [
  "Product Owner",
  "Firm Administrator",
  "Branch Admin",
  "Accountant",
  "Cashier",
  "Salesperson",
  "Viewer",
] as const;

type UserRole = (typeof userRoles)[number];
type NavigationSection = { title: string; items: { label: string; icon: LucideIcon }[] };

function toLocalDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDashboardDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date).toUpperCase();
}

function parseReportDate(value: string) {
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

function getReportDateRange(period: string, today: Date, fromDate: string, toDate: string) {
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

const roleProfiles: Record<UserRole, {
  name: string;
  title: string;
  scope: string;
  description: string;
  icon: LucideIcon;
  initials: string;
  workspace: string;
}> = {
  "Product Owner": {
    name: "Nadeesha Silva",
    title: "Product owner",
    scope: "Platform-wide access",
    description: "Manage firms, users and platform health.",
    icon: ShieldCheck,
    initials: "NS",
    workspace: "Book-Keeper platform",
  },
  "Firm Administrator": {
    name: "Ishara Fernando",
    title: "Firm administrator",
    scope: "All businesses and branches",
    description: "Oversee your firm, branches and subscriptions.",
    icon: Building2,
    initials: "IF",
    workspace: "Serendib Holdings",
  },
  "Branch Admin": {
    name: "Amaya Perera",
    title: "Branch administrator",
    scope: "Colombo · Main branch",
    description: "Manage every accounting workflow in your branch.",
    icon: LayoutDashboard,
    initials: "AP",
    workspace: "Serendib Traders",
  },
  Accountant: {
    name: "Sahan Silva",
    title: "Accountant",
    scope: "Colombo · Main branch",
    description: "Work with journals, reconciliations and reports.",
    icon: BookOpen,
    initials: "SS",
    workspace: "Serendib Traders",
  },
  Cashier: {
    name: "Nimal Perera",
    title: "Cashier",
    scope: "Cash book · Colombo",
    description: "Record cash receipts and payments, and check closing.",
    icon: Wallet,
    initials: "NP",
    workspace: "Serendib Traders",
  },
  Salesperson: {
    name: "Kasuni Fernando",
    title: "Salesperson",
    scope: "Sales · Colombo",
    description: "Create invoices and follow up on customer payments.",
    icon: ShoppingBag,
    initials: "KF",
    workspace: "Serendib Traders",
  },
  Viewer: {
    name: "Dilshan Perera",
    title: "Viewer",
    scope: "Read-only · Colombo",
    description: "Review balances, statements and financial reports.",
    icon: Eye,
    initials: "DP",
    workspace: "Serendib Traders",
  },
};

const branchAdminNavigation: NavigationSection[] = [
  {
    title: "Workspace",
    items: [{ label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Accounting",
    items: [
      { label: "Cash book", icon: Wallet },
      { label: "Sales journal", icon: BookOpen },
      { label: "Journal entries", icon: BookOpen },
      { label: "Approval queue", icon: ShieldCheck },
      { label: "Chart of accounts", icon: Activity },
      { label: "Bank book", icon: Building2 },
      { label: "Bank reconciliation", icon: Building2 },
    ],
  },
  {
    title: "Business",
    items: [
      { label: "Invoices", icon: FileText },
      { label: "Customers", icon: UsersRound },
      { label: "Suppliers", icon: UsersRound },
      { label: "Customer statements", icon: FileText },
      { label: "Supplier statements", icon: FileText },
      { label: "Bills & expenses", icon: ShoppingBag },
      { label: "Petty cash", icon: Wallet },
    ],
  },
  {
    title: "Insights",
    items: [{ label: "Reports", icon: FileBarChart }, { label: "Daily summary", icon: CalendarDays }],
  },
  {
    title: "Administration",
    items: [{ label: "Users", icon: UsersRound }, { label: "Audit log", icon: ShieldCheck }, { label: "Month-end close", icon: CalendarDays }, { label: "Branch settings", icon: Settings2 }],
  },
];

const roleNavigation: Record<UserRole, NavigationSection[]> = {
  "Product Owner": [
    { title: "Platform", items: [{ label: "Dashboard", icon: LayoutDashboard }, { label: "Firms", icon: Building2 }, { label: "Businesses", icon: Building2 }, { label: "Branches", icon: Wallet }, { label: "System users", icon: UsersRound }] },
    { title: "Operations", items: [{ label: "Subscriptions", icon: CreditCard }, { label: "Subscription plans", icon: Settings2 }, { label: "Reports", icon: FileBarChart }, { label: "Audit log", icon: ShieldCheck }] },
  ],
  "Firm Administrator": [
    { title: "Firm", items: [{ label: "Dashboard", icon: LayoutDashboard }, { label: "Businesses", icon: Building2 }, { label: "Branches", icon: Wallet }, { label: "Users", icon: UsersRound }] },
    { title: "Operations", items: [{ label: "Subscriptions", icon: CreditCard }, { label: "Reports", icon: FileBarChart }, { label: "Audit log", icon: ShieldCheck }, { label: "Firm settings", icon: Settings2 }] },
  ],
  "Branch Admin": branchAdminNavigation,
  Accountant: [
    { title: "Workspace", items: [{ label: "Dashboard", icon: LayoutDashboard }] },
    { title: "Accounting", items: [{ label: "Cash book", icon: Wallet }, { label: "Journal entries", icon: BookOpen }, { label: "Approval queue", icon: ShieldCheck }, { label: "Chart of accounts", icon: Activity }, { label: "Bank book", icon: Building2 }, { label: "Bank reconciliation", icon: Building2 }, { label: "Petty cash", icon: CreditCard }] },
    { title: "Business", items: [{ label: "Sales journal", icon: BookOpen }, { label: "Invoices", icon: FileText }, { label: "Customers", icon: UsersRound }, { label: "Suppliers", icon: UsersRound }, { label: "Customer statements", icon: FileText }, { label: "Supplier statements", icon: FileText }, { label: "Bills & expenses", icon: ShoppingBag }] },
    { title: "Insights", items: [{ label: "Reports", icon: FileBarChart }, { label: "Daily summary", icon: CalendarDays }, { label: "Audit log", icon: ShieldCheck }, { label: "Month-end close", icon: CalendarDays }] },
  ],
  Cashier: [
    { title: "Workspace", items: [{ label: "Dashboard", icon: LayoutDashboard }] },
    { title: "Cash operations", items: [{ label: "Cash book", icon: Wallet }, { label: "Invoices", icon: FileText }, { label: "Daily summary", icon: FileBarChart }] },
  ],
  Salesperson: [
    { title: "Workspace", items: [{ label: "Dashboard", icon: LayoutDashboard }] },
    { title: "Sales", items: [{ label: "Sales journal", icon: BookOpen }, { label: "Invoices", icon: FileText }, { label: "Customers", icon: UsersRound }, { label: "Sales returns", icon: ArrowDownRight }, { label: "Sales reports", icon: FileBarChart }, { label: "Customer statements", icon: FileText }] },
  ],
  Viewer: [
    { title: "Workspace", items: [{ label: "Dashboard", icon: LayoutDashboard }] },
    { title: "Books & records", items: [{ label: "Cash book", icon: Wallet }, { label: "Sales journal", icon: BookOpen }, { label: "Chart of accounts", icon: Activity }, { label: "Bank book", icon: Building2 }, { label: "Petty cash", icon: CreditCard }, { label: "Invoices", icon: FileText }, { label: "Customers", icon: UsersRound }, { label: "Suppliers", icon: UsersRound }, { label: "Customer statements", icon: FileText }, { label: "Supplier statements", icon: FileText }, { label: "Bills & expenses", icon: ShoppingBag }] },
    { title: "Insights", items: [{ label: "Reports", icon: FileBarChart }, { label: "Daily summary", icon: CalendarDays }, { label: "Audit log", icon: ShieldCheck }] },
  ],
};

const initialActivity: ActivityItem[] = [
  {
    id: "BK-1048",
    title: "Invoice payment received",
    detail: "Nimal Stores · INV-2026-048",
    category: "Sales",
    date: "Today, 10:42 AM",
    amount: 125000,
    direction: "in",
    status: "Completed",
    kind: "Payment",
  },
  {
    id: "BK-1047",
    title: "Office supplies",
    detail: "Metro Stationery · BILL-2026-031",
    category: "Office expenses",
    date: "Today, 9:18 AM",
    amount: 18750,
    direction: "out",
    status: "For review",
    kind: "Expense",
  },
  {
    id: "BK-1046",
    title: "Service invoice created",
    detail: "Greenline Solutions · INV-2026-047",
    category: "Sales",
    date: "Yesterday",
    amount: 248000,
    direction: "in",
    status: "Awaiting payment",
    kind: "Invoice",
  },
  {
    id: "BK-1045",
    title: "Branch cash deposit",
    detail: "Cash · Sampath Bank",
    category: "Transfer",
    date: "Yesterday",
    amount: 85000,
    direction: "out",
    status: "Completed",
    kind: "Transfer",
  },
  {
    id: "BK-1044",
    title: "Monthly internet",
    detail: "Lanka Bell · BILL-2026-029",
    category: "Utilities",
    date: "11 Dec 2026",
    amount: 12500,
    direction: "out",
    status: "Completed",
    kind: "Expense",
  },
];

const accounts = [
  { name: "Commercial Bank", number: "•• 4821", balance: 1245600, tone: "featured", icon: Building2 },
  { name: "Sampath Bank", number: "•• 1904", balance: 862450, tone: "plain", icon: Building2 },
  { name: "Petty cash", number: "Main branch", balance: 35400, tone: "plain", icon: Wallet },
];

const monthBars = [
  { label: "Jul", income: 42, expenses: 25 },
  { label: "Aug", income: 56, expenses: 36 },
  { label: "Sep", income: 49, expenses: 30 },
  { label: "Oct", income: 72, expenses: 40 },
  { label: "Nov", income: 63, expenses: 37 },
  { label: "Dec", income: 86, expenses: 48 },
];

const yearBars = [
  { label: "Jan", income: 48, expenses: 31 },
  { label: "Feb", income: 54, expenses: 34 },
  { label: "Mar", income: 61, expenses: 38 },
  { label: "Apr", income: 52, expenses: 33 },
  { label: "May", income: 65, expenses: 41 },
  { label: "Jun", income: 58, expenses: 35 },
  ...monthBars,
];

const weekBars = [
  { label: "1–7", income: 48, expenses: 28 },
  { label: "8–14", income: 71, expenses: 42 },
  { label: "15–21", income: 58, expenses: 34 },
  { label: "22–31", income: 86, expenses: 49 },
];

const pageDescriptions: Record<string, string> = {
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
  "Audit log": "Review a sample history of important workspace events.",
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

const moduleRows: Record<string, { columns: string[]; rows: string[][] }> = {
  "Journal entries": {
    columns: ["Reference", "Description", "Date", "State", "Amount"],
    rows: [
      ["JE-2026-1048", "Customer payment · Nimal Stores", "13 Dec 2026", "Posted", "LKR 125,000.00"],
      ["JE-2026-1047", "Office supplies · Metro Stationery", "13 Dec 2026", "Pending approval", "LKR 18,750.00"],
      ["JE-2026-1045", "Cash deposit to Sampath Bank", "12 Dec 2026", "Posted", "LKR 85,000.00"],
    ],
  },
  "Approval queue": {
    columns: ["Reference", "Description", "Submitted", "Decision", "Amount"],
    rows: [
      ["JE-2026-1047", "Office supplies · Metro Stationery", "13 Dec 2026", "Pending approval", "LKR 18,750.00"],
      ["JE-2026-1044", "VAT adjustment · December", "12 Dec 2026", "Pending approval", "LKR 9,450.00"],
    ],
  },
  "Chart of accounts": {
    columns: ["Code", "Account", "Type", "Balance", "Status"],
    rows: [
      ["1000", "Cash on hand", "Asset", "LKR 248,500.00", "Active"],
      ["1010", "Commercial Bank", "Asset", "LKR 1,245,600.00", "Active"],
      ["1200", "Accounts receivable", "Asset", "LKR 612,450.00", "Active"],
      ["4000", "Sales income", "Revenue", "LKR 1,842,300.00", "Active"],
    ],
  },
  "Bank reconciliation": {
    columns: ["Statement date", "Description", "Reference", "Book status", "Amount"],
    rows: [
      ["13 Dec 2026", "Customer transfer · Nimal Stores", "TRX-87291", "Matched", "LKR 125,000.00"],
      ["12 Dec 2026", "Cash deposit", "DEP-1045", "Matched", "LKR 85,000.00"],
      ["12 Dec 2026", "Bank service charge", "FEE-9041", "For review", "LKR 1,250.00"],
    ],
  },
  Invoices: {
    columns: ["Invoice", "Customer", "Issued", "Due date", "Status", "Total", "Paid", "Outstanding"],
    rows: [
      ["INV-2026-048", "Nimal Stores", "13 Dec 2026", "27 Dec 2026", "Partially paid", "LKR 185,000.00", "LKR 65,000.00", "LKR 120,000.00"],
      ["INV-2026-047", "Greenline Solutions", "12 Dec 2026", "26 Dec 2026", "Awaiting payment", "LKR 248,000.00", "LKR 0.00", "LKR 248,000.00"],
      ["INV-2026-046", "Kandy Fresh Market", "10 Dec 2026", "24 Dec 2026", "Paid", "LKR 96,500.00", "LKR 96,500.00", "LKR 0.00"],
    ],
  },
  Customers: {
    columns: ["Customer", "Contact", "Open invoices", "Outstanding", "Credit limit", "Status"],
    rows: [
      ["Nimal Stores", "Colombo · 077 123 4567", "2", "LKR 185,000.00", "LKR 500,000.00", "Active"],
      ["Greenline Solutions", "Colombo · 011 234 5678", "1", "LKR 248,000.00", "LKR 1,000,000.00", "Active"],
      ["Kandy Fresh Market", "Kandy · 081 222 3344", "0", "LKR 0.00", "LKR 250,000.00", "Active"],
    ],
  },
  Suppliers: {
    columns: ["Supplier", "Contact", "Open bills", "Outstanding", "Status"],
    rows: [
      ["Metro Stationery", "Colombo · 011 234 5100", "1", "LKR 18,750.00", "Active"],
      ["City Wholesale", "Colombo · 011 555 0180", "1", "LKR 78,400.00", "Active"],
      ["Lanka Bell", "Colombo · 011 234 2000", "0", "LKR 0.00", "Active"],
    ],
  },
  "Bills & expenses": {
    columns: ["Supplier", "Category", "Date", "Status", "Amount", "Paid", "Outstanding"],
    rows: [
      ["Metro Stationery", "Office expenses", "13 Dec 2026", "For review", "LKR 18,750.00", "LKR 0.00", "LKR 18,750.00"],
      ["Lanka Bell", "Utilities", "11 Dec 2026", "Paid", "LKR 12,500.00", "LKR 12,500.00", "LKR 0.00"],
      ["City Wholesale", "Purchases", "09 Dec 2026", "Due soon", "LKR 78,400.00", "LKR 0.00", "LKR 78,400.00"],
    ],
  },
  "Petty cash": {
    columns: ["Date", "Description", "Category", "Recorded by", "Amount", "Status"],
    rows: [
      ["13 Dec 2026", "Delivery supplies", "Transport", "A. Perera", "LKR 4,500.00", "Completed"],
      ["12 Dec 2026", "Tea and refreshments", "Staff welfare", "S. Silva", "LKR 2,250.00", "Completed"],
      ["11 Dec 2026", "Replenishment", "Cash transfer", "A. Perera", "LKR 25,000.00", "Completed"],
    ],
  },
  Firms: {
    columns: ["Firm", "Businesses", "Branches", "Status"],
    rows: [
      ["Serendib Holdings", "4", "12", "Active"],
      ["Lakeside Group", "2", "7", "Active"],
      ["Hill Country Partners", "3", "9", "Review"],
    ],
  },
  "System users": {
    columns: ["User", "Role", "Firm", "Status"],
    rows: [
      ["Ishara Fernando", "Firm administrator", "Serendib Holdings", "Active"],
      ["Sahan Silva", "Accountant", "Lakeside Group", "Active"],
      ["Kasuni Fernando", "Salesperson", "Serendib Holdings", "Offline"],
    ],
  },
  Businesses: {
    columns: ["Business", "Code", "Branches", "Status"],
    rows: [
      ["Serendib Traders", "ST-001", "3", "Active"],
      ["Serendib Wholesale", "SW-002", "5", "Active"],
      ["Serendib Services", "SS-003", "4", "Active"],
    ],
  },
  Branches: {
    columns: ["Branch", "Business", "Subscription", "Status"],
    rows: [
      ["Colombo · Main", "Serendib Traders", "Renews 31 Dec", "Active"],
      ["Kandy · City", "Serendib Traders", "Renews 08 Jan", "Active"],
      ["Galle · Fort", "Serendib Wholesale", "Payment due", "Review"],
    ],
  },
  Users: {
    columns: ["User", "Role", "Assigned branch", "Status"],
    rows: [
      ["Amaya Perera", "Branch Admin", "Colombo · Main", "Active"],
      ["Sahan Silva", "Accountant", "Colombo · Main", "Active"],
      ["Kasuni Fernando", "Salesperson", "Kandy · City", "Active"],
    ],
  },
  Subscriptions: {
    columns: ["Branch", "Plan", "Renewal date", "Status"],
    rows: [
      ["Colombo · Main", "Annual", "31 Dec 2026", "Active"],
      ["Kandy · City", "Monthly", "08 Jan 2027", "Active"],
      ["Galle · Fort", "Monthly", "10 Dec 2026", "Expired · read-only"],
    ],
  },
  "Subscription plans": {
    columns: ["Plan", "Billing interval", "Price per branch", "Status"],
    rows: [
      ["Monthly", "Monthly", "LKR 4,500.00", "Active"],
      ["Annual", "Annual", "LKR 45,000.00", "Active"],
    ],
  },
  "Audit log": {
    columns: ["Date", "Event", "Actor", "Scope", "Status"],
    rows: [
      ["13 Dec 2026", "Invoice preview opened", "Kasuni Fernando", "Colombo · Main", "Completed"],
      ["13 Dec 2026", "User role reviewed", "Ishara Fernando", "Serendib Holdings", "Completed"],
      ["12 Dec 2026", "Branch subscription checked", "Nadeesha Silva", "Platform", "Completed"],
    ],
  },
  "Cash book": {
    columns: ["Date", "Description", "Entry type", "Status", "Amount"],
    rows: [
      ["13 Dec 2026", "Customer receipt · Nimal Stores", "Receipt", "Pending", "LKR 125,000.00"],
      ["13 Dec 2026", "Office supplies", "Payment", "For review", "LKR 18,750.00"],
      ["12 Dec 2026", "Cash closing", "Daily close", "Completed", "LKR 248,500.00"],
    ],
  },
  "Daily summary": {
    columns: ["Measure", "Today", "Status"],
    rows: [
      ["Cash receipts", "LKR 125,000.00", "Completed"],
      ["Cash payments", "LKR 18,750.00", "Completed"],
      ["Closing verification", "Awaiting count", "Pending"],
    ],
  },
  "Sales journal": {
    columns: ["Reference", "Customer", "Date", "Status", "Amount"],
    rows: [
      ["INV-2026-048", "Nimal Stores", "13 Dec 2026", "Partially paid", "LKR 185,000.00"],
      ["INV-2026-047", "Greenline Solutions", "12 Dec 2026", "Awaiting payment", "LKR 248,000.00"],
      ["INV-2026-046", "Kandy Fresh Market", "10 Dec 2026", "Paid", "LKR 96,500.00"],
    ],
  },
  "Sales reports": {
    columns: ["Period", "Invoices", "Collected", "Outstanding"],
    rows: [
      ["Today", "8", "LKR 125,000.00", "LKR 84,500.00"],
      ["This week", "34", "LKR 684,000.00", "LKR 246,500.00"],
      ["This month", "126", "LKR 1,842,300.00", "LKR 612,450.00"],
    ],
  },
  "Sales returns": {
    columns: ["Credit note", "Customer", "Date", "Reason", "Status", "Amount"],
    rows: [
      ["CN-2026-006", "Nimal Stores", "12 Dec 2026", "Damaged goods", "Approved", "LKR 12,500.00"],
      ["CN-2026-005", "Kandy Fresh Market", "09 Dec 2026", "Invoice correction", "Pending", "LKR 8,000.00"],
    ],
  },
  "Customer statements": {
    columns: ["Customer", "Opening balance", "Invoices", "Payments", "Closing balance"],
    rows: [
      ["Nimal Stores", "LKR 60,000.00", "LKR 185,000.00", "LKR 125,000.00", "LKR 120,000.00"],
      ["Greenline Solutions", "LKR 0.00", "LKR 248,000.00", "LKR 0.00", "LKR 248,000.00"],
    ],
  },
  "Supplier statements": {
    columns: ["Supplier", "Opening balance", "Bills", "Payments", "Closing balance"],
    rows: [
      ["Metro Stationery", "LKR 0.00", "LKR 18,750.00", "LKR 0.00", "LKR 18,750.00"],
      ["City Wholesale", "LKR 25,000.00", "LKR 78,400.00", "LKR 25,000.00", "LKR 78,400.00"],
    ],
  },
  "Bank book": {
    columns: ["Account", "Reference", "Date", "Status", "Amount"],
    rows: [
      ["Commercial Bank", "TRX-87291", "13 Dec 2026", "Matched", "LKR 125,000.00"],
      ["Sampath Bank", "DEP-1045", "12 Dec 2026", "Matched", "LKR 85,000.00"],
      ["Commercial Bank", "FEE-9041", "12 Dec 2026", "For review", "LKR 1,250.00"],
    ],
  },
  "Month-end close": {
    columns: ["Checklist item", "Owner", "Status", "Details"],
    rows: [
      ["Post or resolve pending entries", "Branch Admin", "Pending", "1 journal needs review"],
      ["Reconcile bank accounts", "Accountant", "In progress", "1 unmatched statement item"],
      ["Verify physical cash count", "Cashier", "Pending", "Today's closing not started"],
      ["Review petty cash balance", "Branch Admin", "Completed", "LKR 35,400.00 verified"],
      ["Generate period reports", "Branch Admin", "Pending", "Reports not exported"],
    ],
  },
  "Branch settings": {
    columns: ["Setting", "Current value", "Description"],
    rows: [
      ["Branch name", "Colombo · Main", "Branch profile and contact details"],
      ["Invoice prefix", "INV-2026", "Configurable branch invoice numbering"],
      ["Base currency", "LKR", "Sri Lankan Rupees · two decimal places"],
      ["Reporting period", "Calendar month", "Default report date range"],
    ],
  },
  "Firm settings": {
    columns: ["Setting", "Current value", "Description"],
    rows: [
      ["Firm name", "Serendib Holdings", "Firm profile and contact details"],
      ["Default currency", "LKR", "Sri Lankan Rupees"],
      ["Notifications", "In-app and email", "Important approval and renewal alerts"],
      ["Reporting period", "Calendar month", "Default reporting date range"],
    ],
  },
};

const reportCatalog = [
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

const workflowSpecs: Record<WorkflowAction, WorkflowSpec> = {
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
  "bank-statement-import": {
    title: "Import bank statement", targetPage: "Bank reconciliation", status: "For review",
    fields: [
      { key: "account", label: "Bank account", type: "select", required: true, options: ["Commercial Bank · 4821", "Sampath Bank · 1904"] },
      { key: "file", label: "Statement CSV", type: "file", required: true, accept: ".csv,text/csv" },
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
    fields: [
      { key: "business", label: "Business name", required: true },
      { key: "code", label: "Business code", required: true },
      { key: "firm", label: "Parent firm", type: "select", required: true, options: ["Serendib Holdings", "Lakeside Group"] },
    ],
  },
  "branch-create": {
    title: "Create branch", targetPage: "Branches", status: "Active",
    fields: [
      { key: "branch", label: "Branch name", required: true },
      { key: "code", label: "Branch code", required: true },
      { key: "business", label: "Parent business", type: "select", required: true, options: ["Serendib Traders", "Serendib Wholesale", "Serendib Services"] },
      { key: "plan", label: "Subscription plan", type: "select", required: true, options: ["Monthly", "Annual"] },
    ],
  },
  "subscription-payment": {
    title: "Record branch subscription payment", targetPage: "Subscriptions", status: "Awaiting verification",
    fields: [
      { key: "branch", label: "Branch", type: "select", required: true, options: ["Colombo · Main", "Kandy · City", "Galle · Fort"] },
      { key: "plan", label: "Billing plan", type: "select", required: true, options: ["Monthly", "Annual"] },
      { key: "amount", label: "Amount paid (LKR)", type: "number", required: true, step: "0.01" },
      { key: "paymentDate", label: "Payment date", type: "date", required: true },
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

const pageActionDefinitions: Record<string, { label: string; action: WorkflowAction | ActionKind }[]> = {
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
  "Bank reconciliation": [{ label: "Import statement CSV", action: "bank-statement-import" }],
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
  Users: [{ label: "Invite user", action: "user-invite" }],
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

const workflowRoles: Record<WorkflowAction, UserRole[]> = {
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
  "bank-statement-import": ["Branch Admin", "Accountant"],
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
  "branch-create": ["Firm Administrator"],
  "subscription-payment": ["Firm Administrator"],
  "subscription-verify": ["Product Owner"],
  "subscription-plan": ["Product Owner"],
  "period-close": ["Branch Admin"],
  "settings-save": ["Branch Admin", "Firm Administrator"],
};

function canUseAction(role: UserRole, action: WorkflowAction | ActionKind) {
  if (action === "invoice") return role === "Branch Admin" || role === "Salesperson" || role === "Cashier";
  if (action === "sale") return role === "Branch Admin" || role === "Salesperson";
  if (action === "expense") return role === "Branch Admin";
  return workflowRoles[action].includes(role);
}

function getPageActions(page: string, role: UserRole) {
  return (pageActionDefinitions[page] ?? []).filter(({ action }) => canUseAction(role, action));
}

function rowActionText(page: string, row: string[], roleTitle: string) {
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
  if (page === "Bank reconciliation" && row[3] !== "Matched") return "Match transaction";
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
  const canManageStatus = (page === "Firms" || page === "System users") && roleTitle === "Product owner"
    || (page === "Businesses" || page === "Branches") && ["Product owner", "Firm administrator"].includes(roleTitle)
    || page === "Users" && roleTitle === "Firm administrator";
  if (canManageStatus && row[3]) return row[3].toLowerCase() === "active" ? "Deactivate" : "Activate";
  if (page === "Cash book" && roleTitle === "Cashier") {
    if (row[2]?.toLowerCase() === "receipt") return "Print receipt";
    if (row[2]?.toLowerCase() === "payment") return "View payment";
    return "View closing";
  }
  return "View details";
}

function money(amount: number) {
  return new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    minimumFractionDigits: 2,
  }).format(amount);
}

function mapApiRoleToUserRole(apiRole: ApiRole): UserRole {
  switch (apiRole) {
    case "product_owner":
      return "Product Owner";
    case "firm_admin":
      return "Firm Administrator";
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

function initialsFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "BK";
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return local.slice(0, 2).toUpperCase() || "BK";
}

function LoginScreen({
  onAuthenticated,
}: {
  onAuthenticated: (resp: AuthTokensResponse) => void;
}) {
  const [mode, setMode] = useState<"login" | "register" | "reset">("login");
  const [companyName, setCompanyName] = useState("");
  const [tenantDomain, setTenantDomain] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [resetMessage, setResetMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    if (!tenantDomain.trim()) {
      setAuthError("Enter your firm domain (e.g. acme).");
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setAuthError("Enter a valid email address.");
      return;
    }
    if (!password) {
      setAuthError("Enter your password.");
      return;
    }
    setSubmitting(true);
    try {
      const resp = await loginWithPassword(tenantDomain.trim().toLowerCase(), email.trim(), password);
      saveStoredTokens(resp.access_token, resp.refresh_token);
      onAuthenticated(resp);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign in failed. Verify the Go API is running.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    if (!companyName.trim() || !tenantDomain.trim()) {
      setAuthError("Company name and firm domain are required.");
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setAuthError("Enter a valid email address.");
      return;
    }
    if (
      password.length < 8 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/\d/.test(password) ||
      !/[^A-Za-z0-9]/.test(password)
    ) {
      setAuthError("Password must be 8+ characters and include uppercase, lowercase, number, and special character.");
      return;
    }
    setSubmitting(true);
    try {
      const resp = await registerFirmAccount(
        companyName.trim(),
        tenantDomain.trim().toLowerCase(),
        email.trim(),
        password
      );
      saveStoredTokens(resp.access_token, resp.refresh_token);
      onAuthenticated(resp);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    setResetMessage("");
    if (!tenantDomain.trim() || !email.trim()) {
      setAuthError("Enter your firm domain and email address.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await requestPasswordReset(tenantDomain.trim().toLowerCase(), email.trim());
      setResetMessage(
        res.dev_reset_token
          ? `${res.message} (Dev token: ${res.dev_reset_token})`
          : res.message
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not request password reset.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-story">
        <div className="auth-brand-lockup">
          <span className="brand-mark"><BookOpen size={19} strokeWidth={2.5} /></span>
          <span className="brand-name">
            <strong>bookkeeper</strong>
            <small>FINANCE, IN GOOD ORDER</small>
          </span>
        </div>
        <div className="auth-story-content">
          <span className="auth-kicker"><span className="live-dot" /> ACCOUNTING, WITH CLARITY</span>
          <h1>One clear view.<br />Every role in sync.</h1>
          <p>Keep your firm’s day-to-day finances in order, from the first customer invoice to the month-end close.</p>
          <div className="auth-story-card">
            <div className="auth-story-card-top">
              <span className="auth-story-icon"><ShieldCheck size={18} /></span>
              <span><strong>Built around your team</strong><small>Workspaces automatically adapt to your authenticated RBAC role.</small></span>
            </div>
            <div className="auth-role-stack" aria-hidden="true">
              {userRoles.slice(0, 5).map((r) => (
                <span key={r}>{roleProfiles[r].initials}</span>
              ))}
              <small>RS256 JWT · PostgreSQL RLS</small>
            </div>
          </div>
        </div>
        <div className="auth-story-footer">
          <span><ShieldCheck size={15} /> Tenant-scoped workspaces</span>
          <span>Designed for Sri Lankan businesses</span>
        </div>
        <div className="auth-orbit auth-orbit-one" />
        <div className="auth-orbit auth-orbit-two" />
      </aside>

      <main className="auth-main">
        <section className="auth-card" aria-labelledby="login-title">
          <div className="auth-heading">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <span className="auth-kicker">WELCOME TO BOOK-KEEPER</span>
              <ApiStatusBadge />
            </div>
            <h2 id="login-title">
              {mode === "register"
                ? "Create your firm workspace"
                : mode === "reset"
                  ? "Reset your password"
                  : "Sign in to your workspace"}
            </h2>
            <p>
              {mode === "register"
                ? "Register a new firm and initial Firm Administrator account."
                : mode === "reset"
                  ? "Enter your firm domain and registered email to request a reset token."
                  : "Sign in with your firm account. Your role and permissions are loaded automatically."}
            </p>
          </div>

          {mode === "reset" && (
            <form className="auth-form" onSubmit={(e) => { void submitReset(e); }}>
              <label className="auth-field">
                <span>Firm domain</span>
                <span className="auth-input-wrap">
                  <Building2 size={17} aria-hidden="true" />
                  <input type="text" value={tenantDomain} onChange={(e) => setTenantDomain(e.target.value)} placeholder="acme" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Email address</span>
                <span className="auth-input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.lk" autoComplete="email" required />
                </span>
              </label>
              {authError && <p className="form-error" role="alert">{authError}</p>}
              {resetMessage && <p className="auth-api-note" role="status">{resetMessage}</p>}
              <button type="submit" className="button button-primary auth-signin" disabled={submitting}>
                {submitting ? "Requesting..." : "Request reset"} <ArrowRight size={16} />
              </button>
              <button type="button" className="button button-secondary auth-signin" onClick={() => { setMode("login"); setAuthError(""); setResetMessage(""); }}>
                Back to sign in
              </button>
            </form>
          )}

          {mode === "register" && (
            <form className="auth-form" onSubmit={(e) => { void submitRegister(e); }}>
              <label className="auth-field">
                <span>Company name</span>
                <span className="auth-input-wrap">
                  <Building2 size={17} aria-hidden="true" />
                  <input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Acme Lanka Pvt Ltd" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Firm domain (slug)</span>
                <span className="auth-input-wrap">
                  <Building2 size={17} aria-hidden="true" />
                  <input type="text" value={tenantDomain} onChange={(e) => setTenantDomain(e.target.value)} placeholder="acme" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Admin email</span>
                <span className="auth-input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@acme.lk" autoComplete="email" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Password</span>
                <span className="auth-input-wrap">
                  <LockKeyhole size={17} aria-hidden="true" />
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min 8 chars, upper, lower, number, symbol" autoComplete="new-password" required />
                </span>
              </label>
              {authError && <p className="form-error" role="alert">{authError}</p>}
              <button type="submit" className="button button-primary auth-signin" disabled={submitting}>
                {submitting ? "Creating firm..." : "Create firm & sign in"} <ArrowRight size={16} />
              </button>
              <button type="button" className="button button-secondary auth-signin" onClick={() => { setMode("login"); setAuthError(""); }}>
                Already have a firm? Sign in
              </button>
            </form>
          )}

          {mode === "login" && (
            <form className="auth-form" onSubmit={(e) => { void submitLogin(e); }}>
              <label className="auth-field">
                <span>Firm domain</span>
                <span className="auth-input-wrap">
                  <Building2 size={17} aria-hidden="true" />
                  <input type="text" value={tenantDomain} onChange={(e) => setTenantDomain(e.target.value)} placeholder="acme" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Email address</span>
                <span className="auth-input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@acme.lk" autoComplete="email" required />
                </span>
              </label>
              <label className="auth-field">
                <span>Password</span>
                <span className="auth-input-wrap">
                  <LockKeyhole size={17} aria-hidden="true" />
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" autoComplete="current-password" required />
                </span>
              </label>
              <div className="auth-form-meta">
                <span><ShieldCheck size={14} /> Verified via RS256 JWT</span>
                <button type="button" onClick={() => { setMode("reset"); setAuthError(""); }}>Forgot password?</button>
              </div>
              {authError && <p className="form-error" role="alert">{authError}</p>}
              <button type="submit" className="button button-primary auth-signin" disabled={submitting}>
                {submitting ? "Signing in..." : "Sign in"} <ArrowRight size={16} />
              </button>
              <div className="auth-divider"><span>NEW TO BOOK-KEEPER?</span></div>
              <button type="button" className="button button-secondary auth-signin" onClick={() => { setMode("register"); setAuthError(""); }}>
                Register a new firm <ArrowRight size={16} />
              </button>
            </form>
          )}
        </section>
        <footer className="auth-main-footer">© 2026 Book-Keeper <span>•</span> Secure finance, in good order</footer>
      </main>
    </div>
  );
}

export default function AppDashboard() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authTenant, setAuthTenant] = useState<AuthTenant | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const signedIn = authUser !== null;
  const role: UserRole = authUser ? mapApiRoleToUserRole(authUser.role) : "Viewer";

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      const { accessToken, refreshToken } = getStoredTokens();
      if (!accessToken && !refreshToken) {
        if (active) setCheckingSession(false);
        return;
      }
      try {
        if (accessToken) {
          const me = await fetchCurrentUser(accessToken);
          if (active) {
            setAuthUser(me.user);
            setAuthTenant(me.tenant);
          }
          return;
        }
      } catch {
        // Access token may be expired (15m); fall through to refresh token rotation.
      }
      if (refreshToken) {
        try {
          const refreshed = await refreshAuthTokens(refreshToken);
          saveStoredTokens(refreshed.access_token, refreshed.refresh_token);
          if (active) {
            setAuthUser(refreshed.user);
            setAuthTenant(refreshed.tenant);
          }
          return;
        } catch {
          clearStoredTokens();
        }
      }
    }
    void restoreSession().finally(() => {
      if (active) setCheckingSession(false);
    });
    return () => {
      active = false;
    };
  }, []);
  const [activePage, setActivePage] = useState("Dashboard");
  const [activity, setActivity] = useState(initialActivity);
  const [previewModules, setPreviewModules] = useState(moduleRows);
  const [pettyCashBalance, setPettyCashBalance] = useState(35400);
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("Last 6 months");
  const [activityStatusFilter, setActivityStatusFilter] = useState("All activity");
  const [dialog, setDialog] = useState<ActionKind | null>(null);
  const [workflowDialog, setWorkflowDialog] = useState<WorkflowAction | null>(null);
  const [workflowInitialValues, setWorkflowInitialValues] = useState<Record<string, string>>({});
  const [editingRecord, setEditingRecord] = useState<{ page: string; key: string } | null>(null);
  const [billPaymentKey, setBillPaymentKey] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [toast, setToast] = useState("");
  const [formError, setFormError] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [customer, setCustomer] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [invoiceType, setInvoiceType] = useState("Credit");
  const [quantity, setQuantity] = useState("1");
  const [discount, setDiscount] = useState("0");

  useEffect(() => {
    if (!signedIn) return;

    function handleSearchShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    }

    window.addEventListener("keydown", handleSearchShortcut);
    return () => window.removeEventListener("keydown", handleSearchShortcut);
  }, [signedIn]);

  const filteredActivity = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return activity;
    return activity.filter((item) =>
      [item.title, item.detail, item.category, item.id, item.status]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [activity, search]);

  const profile = roleProfiles[role];
  const rolePages = roleNavigation[role].flatMap((section) => section.items.map((item) => item.label));
  const searchResults = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return [];
    return Object.entries(previewModules)
      .filter(([page]) => rolePages.includes(page))
      .flatMap(([page, data]) => data.rows
        .flatMap((row, rowIndex) => row.join(" ").toLowerCase().includes(query)
          ? [{ page, row, rowIndex }]
          : []))
      .slice(0, 6);
  }, [previewModules, rolePages, search]);
  const isPlatformRole = role === "Product Owner" || role === "Firm Administrator";
  const isCashier = role === "Cashier";
  const isSalesperson = role === "Salesperson";
  const isViewer = role === "Viewer";
  const roleActivity = useMemo(() => {
    let items = filteredActivity;
    if (role === "Cashier") items = items.filter((item) => item.kind === "Payment" || item.category === "Cash book");
    if (role === "Salesperson") items = items.filter((item) => item.category === "Sales" || item.kind === "Invoice");
    if (activityStatusFilter === "Completed") items = items.filter((item) => item.status.toLowerCase().includes("completed") || item.status.toLowerCase().includes("paid"));
    if (activityStatusFilter === "Needs attention") items = items.filter((item) => /pending|review|awaiting|overdue|draft/i.test(item.status));
    return items;
  }, [activityStatusFilter, filteredActivity, role]);

  const activeTitle = activePage === "Dashboard" ? "Overview" : activePage;
  const chartData = period === "This month" ? weekBars : period === "This year" ? yearBars : monthBars;
  const invoiceVatRate = getVatRatePercent() ?? 18;
  const invoiceSubtotal = Math.max(Number(amount) * Number(quantity) - Number(discount), 0);
  const invoiceVat = Math.round((invoiceSubtotal * invoiceVatRate / 100 + Number.EPSILON) * 100) / 100;
  const invoiceTotal = Math.round((invoiceSubtotal + invoiceVat + Number.EPSILON) * 100) / 100;

  function showPage(label: string) {
    if (!rolePages.includes(label)) {
      setToast(`${role} preview does not include access to ${label}.`);
      return;
    }
    setActivePage(label);
    setMobileNavOpen(false);
  }

  function openAction(kind: ActionKind) {
    const allowed = kind === "invoice" || kind === "sale"
      ? role === "Branch Admin" || role === "Salesperson" || role === "Cashier"
      : role === "Branch Admin";
    if (!allowed) {
      setToast(`${role} preview does not have access to that action.`);
      return;
    }
    setDialog(kind);
    setFormError("");
    setDescription("");
    setAmount("");
    setCustomer("");
    setDueDate("");
    setInvoiceType("Credit");
    setQuantity("1");
    setDiscount("0");
  }

  function startWorkflow(action: WorkflowAction | ActionKind) {
    if (!canUseAction(role, action)) {
      setToast(`${role} preview does not have access to that action.`);
      return;
    }
    if (action === "invoice" || action === "sale" || action === "expense") {
      setEditingRecord(null);
      setBillPaymentKey(null);
      openAction(action);
      return;
    }
    setEditingRecord(null);
    setBillPaymentKey(null);
    setWorkflowInitialValues({});
    setWorkflowDialog(action);
    setToast("");
  }

  function addWorkflowRow(action: WorkflowAction, values: Record<string, string>, statusOverride?: string) {
    const spec = workflowSpecs[action];
    const targetPage = action === "user-invite" && role === "Product Owner"
      ? "System users"
      : action === "cash-sale" && role === "Cashier"
        ? "Cash book"
      : action === "settings-save" && activePage === "Firm settings"
        ? "Firm settings"
        : spec.targetPage;
    const data = previewModules[targetPage] ?? { columns: ["Reference", "Description", "Status"], rows: [] };
    const generatedReference = `DEMO-${Date.now().toString().slice(-5)}`;
    const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    const status = statusOverride ?? spec.status;
    const amountValue = Number(values.amount ?? values.counted ?? values.debit ?? "0");
    const firstValue = Object.values(values).find((value) => value.trim()) ?? "Preview record";
    const row = data.columns.map((column) => {
      const label = column.toLowerCase();
      if (label.includes("status") || label.includes("state")) return status;
      if (label.includes("reference") || label.includes("invoice") || label.includes("credit note")) {
        return values.reference || values.invoice || generatedReference;
      }
      if (label.includes("date") || label.includes("issued") || label.includes("renewal")) {
        return values.date || values.paymentDate || values.dueDate || values.period || today;
      }
      if (label.includes("amount") || label.includes("total") || label.includes("balance") || label.includes("collected")) {
        return Number.isFinite(amountValue) && amountValue > 0 ? money(amountValue) : "LKR 0.00";
      }
      if (label.includes("credit limit")) return values.creditLimit ? money(Number(values.creditLimit)) : "LKR 0.00";
      if (label.includes("open invoices") || label.includes("open bills") || label.includes("businesses") || label.includes("branches")) return "0";
      if (label.includes("customer")) return values.customer || "—";
      if (label.includes("supplier")) return values.supplier || "—";
      if (label.includes("description")) return values.description || values.item || values.notes || firstValue;
      if (label.includes("category") || label.includes("reason")) return values.category || values.reason || values.type || "General";
      if (label.includes("type")) return values.type || values.paymentMethod || values.method || spec.title;
      if (label.includes("account")) return values.account || values.debitAccount || values.accountType || values.account || "Cash on hand";
      if (label.includes("business")) return values.business || values.firm || "Serendib Traders";
      if (label.includes("branch")) return values.branch || "Colombo · Main";
      if (label.includes("plan") || label.includes("interval") || label.includes("subscription")) return values.plan || values.interval || "Monthly";
      if (label.includes("role")) return values.role || "Viewer";
      if (label.includes("contact")) return values.email || values.phone || "—";
      if (label.includes("code")) return values.code || values.identifier || generatedReference;
      if (label.includes("name") || label === "firm" || label === "user" || label === "supplier") {
        return values.name || values.firm || values.business || values.customer || values.supplier || values.branch || firstValue;
      }
      if (label.includes("period")) return values.period || values.interval || "Current period";
      if (label.includes("entry type")) return values.type || spec.title;
      if (label === "today" || label.includes("details")) return values.counted || values.notes || values.description || values.date || firstValue;
      if (label.includes("measure")) return spec.title;
      if (label.includes("recorded by") || label.includes("actor") || label.includes("owner")) return profile.name;
      return values.description || values.notes || firstValue;
    });
    setPreviewModules((current) => {
      const next = {
        ...current,
        [targetPage]: { ...data, rows: [row, ...data.rows] },
      };
      if (targetPage !== "Audit log" && current["Audit log"]) {
        const auditRow = [today, `${spec.title} · preview`, profile.name, profile.scope, "Completed"];
        next["Audit log"] = {
          ...current["Audit log"],
          rows: [auditRow, ...current["Audit log"].rows],
        };
      }
      return next;
    });

    if (spec.activityKind) {
      const activityItem: ActivityItem = {
        id: generatedReference,
        title: spec.title,
        detail: values.customer || values.supplier || values.description || values.reference || generatedReference,
        category: role === "Cashier"
          ? "Cash book"
          : action.includes("sale") || action === "invoice-payment"
            ? "Sales"
            : action.includes("petty")
              ? "Petty cash"
              : "Branch operations",
        date: "Just now",
        amount: Number.isFinite(amountValue) ? amountValue : 0,
        direction: spec.direction ?? "out",
        status: `${status} · preview`,
        kind: spec.activityKind,
      };
      setActivity((current) => [activityItem, ...current]);
    }
  }

  async function saveWorkflowAction(values: Record<string, string>, file: File | null) {
    if (!workflowDialog) return;
    if (file && file.size > 5 * 1024 * 1024) {
      setToast("Choose a file smaller than 5 MB for this preview.");
      return;
    }
    if (workflowDialog === "chart-account" && previewModules["Chart of accounts"].rows.some((row) => row[0] === values.code.trim())) {
      setToast("That account code already exists in this preview.");
      return;
    }
    if (workflowDialog === "bank-statement-import" && file) {
      await importCsvFile(file, values.account);
      setWorkflowDialog(null);
      return;
    }
    if (workflowDialog === "opening-import" && file) {
      const content = await file.text();
      const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const cells = (line: string) => line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((cell) => cell.trim().replace(/^"|"$/g, ""));
      const headers = cells(lines[0] ?? "").map((header) => header.toLowerCase());
      const codeIndex = headers.findIndex((header) => header.includes("code"));
      const accountIndex = headers.findIndex((header) => header.includes("account") || header.includes("name"));
      const balanceIndex = headers.findIndex((header) => header.includes("balance"));
      const typeIndex = headers.findIndex((header) => header.includes("type"));
      if (lines.length < 2 || codeIndex < 0 || accountIndex < 0 || balanceIndex < 0) {
        setToast("Opening-balance CSV needs code, account, and balance columns with at least one data row.");
        return;
      }
      const importedRows = lines.slice(1).map((line) => cells(line));
      const validRows = importedRows.filter((row) => {
        const code = Number(row[codeIndex]);
        const balance = Number(row[balanceIndex]?.replace(/[,\s]/g, ""));
        return Number.isInteger(code) && code >= 1000 && code <= 6999 && Boolean(row[accountIndex]) && Number.isFinite(balance);
      });
      if (validRows.length !== importedRows.length) {
        setToast("The opening-balance CSV contains invalid codes, account names, or balances. No rows were imported.");
        return;
      }
      const newRows = validRows.map((row) => [
        row[codeIndex],
        row[accountIndex],
        row[typeIndex] || "Asset",
        money(Number(row[balanceIndex].replace(/[,\s]/g, ""))),
        "Active",
      ]);
      const currentCodes = new Set(previewModules["Chart of accounts"].rows.map((row) => row[0]));
      if (newRows.some((row) => currentCodes.has(row[0]))) {
        setToast("Opening-balance CSV contains an account code already in this preview. No rows were imported.");
        return;
      }
      setPreviewModules((current) => ({
        ...current,
        "Chart of accounts": { ...current["Chart of accounts"], rows: [...newRows, ...current["Chart of accounts"].rows] },
      }));
      setToast(`Imported ${newRows.length} opening-balance row${newRows.length === 1 ? "" : "s"} for review. No balances were posted.`);
      setWorkflowDialog(null);
      return;
    }
    if ((workflowDialog === "customer-import" || workflowDialog === "supplier-import") && file) {
      const lines = (await file.text()).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const cells = (line: string) => line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((cell) => cell.trim().replace(/^"|"$/g, ""));
      const headers = cells(lines[0] ?? "").map((header) => header.toLowerCase());
      const nameIndex = headers.findIndex((header) => header.includes("name") || header.includes("customer") || header.includes("supplier"));
      if (lines.length < 2 || nameIndex < 0) {
        setToast("CSV needs a name, customer, or supplier column and at least one data row.");
        return;
      }
      const emailIndex = headers.findIndex((header) => header.includes("email"));
      const phoneIndex = headers.findIndex((header) => header.includes("phone"));
      const target = workflowDialog === "customer-import" ? "Customers" : "Suppliers";
      const importedRows = lines.slice(1).map((line) => cells(line)).filter((row) => Boolean(row[nameIndex])).map((row) => {
        const base = [
          row[nameIndex],
          [row[emailIndex], row[phoneIndex]].filter(Boolean).join(" · ") || "—",
          "0",
          "LKR 0.00",
        ];
        return target === "Customers" ? [...base, "LKR 0.00", "Active"] : [...base, "Active"];
      });
      if (!importedRows.length) {
        setToast("No named records were found in that CSV.");
        return;
      }
      setPreviewModules((current) => ({
        ...current,
        [target]: { ...current[target], rows: [...importedRows, ...current[target].rows] },
      }));
      setWorkflowDialog(null);
      setToast(`Imported ${importedRows.length} ${target.toLowerCase()} for local review. Nothing was uploaded.`);
      return;
    }
    if (workflowDialog === "period-close") {
      const checklist = previewModules["Month-end close"]?.rows ?? [];
      const incomplete = checklist.some((row) => row[2] !== "Completed");
      if (incomplete) {
        setToast("Complete every month-end checklist item before closing the period.");
        return;
      }
    }
    if (workflowDialog === "customer-edit" && editingRecord?.page === "Customers") {
      const customerRow = previewModules.Customers.rows.find((row) => row[0] === editingRecord.key);
      if (previewModules.Customers.rows.some((row) => row[0] !== editingRecord.key && row[0].toLowerCase() === values.customer.trim().toLowerCase())) {
        setToast("A customer with that name already exists in this preview.");
        return;
      }
      const outstanding = Number(customerRow?.[3]?.replace(/[^\d.-]/g, "") ?? "0");
      const creditLimit = Number(values.creditLimit);
      if (Number.isFinite(creditLimit) && creditLimit < outstanding) {
        setToast(`Credit limit cannot be below the outstanding balance of ${money(outstanding)}.`);
        return;
      }
      const updatedCustomer = (row: string[]) => row[0] === editingRecord.key
        ? row.map((cell, index) => index === 0 ? values.customer.trim()
          : index === 1 ? values.phone.trim() || cell
            : index === 4 ? money(creditLimit)
              : cell)
        : row;
      setPreviewModules((current) => ({
        ...current,
        Customers: { ...current.Customers, rows: current.Customers.rows.map(updatedCustomer) },
        Invoices: {
          ...current.Invoices,
          rows: current.Invoices.rows.map((row) => row.map((cell, index) => index === 1 && cell === editingRecord.key ? values.customer.trim() : cell)),
        },
        "Sales journal": {
          ...current["Sales journal"],
          rows: current["Sales journal"].rows.map((row) => row.map((cell, index) => index === 1 && cell === editingRecord.key ? values.customer.trim() : cell)),
        },
        "Sales returns": {
          ...current["Sales returns"],
          rows: current["Sales returns"].rows.map((row) => row.map((cell, index) => index === 1 && cell === editingRecord.key ? values.customer.trim() : cell)),
        },
        "Customer statements": {
          ...current["Customer statements"],
          rows: current["Customer statements"].rows.map((row) => row.map((cell, index) => index === 0 && cell === editingRecord.key ? values.customer.trim() : cell)),
        },
        "Audit log": {
          ...current["Audit log"],
          rows: [[new Date().toLocaleDateString("en-GB"), `Customer profile updated · ${values.customer.trim()}`, profile.name, profile.scope, "Completed"], ...current["Audit log"].rows],
        },
      }));
      setEditingRecord(null);
      setWorkflowDialog(null);
      setToast("Customer profile updated in this local preview only.");
      return;
    }
    if (workflowDialog === "supplier-edit" && editingRecord?.page === "Suppliers") {
      if (previewModules.Suppliers.rows.some((row) => row[0] !== editingRecord.key && row[0].toLowerCase() === values.supplier.trim().toLowerCase())) {
        setToast("A supplier with that name already exists in this preview.");
        return;
      }
      setPreviewModules((current) => ({
        ...current,
        Suppliers: {
          ...current.Suppliers,
          rows: current.Suppliers.rows.map((row) => row[0] === editingRecord.key
            ? row.map((cell, index) => index === 0 ? values.supplier.trim() : index === 1 ? values.phone.trim() || cell : cell)
            : row),
        },
        "Bills & expenses": {
          ...current["Bills & expenses"],
          rows: current["Bills & expenses"].rows.map((row) => row.map((cell, index) => index === 0 && cell === editingRecord.key ? values.supplier.trim() : cell)),
        },
        "Supplier statements": {
          ...current["Supplier statements"],
          rows: current["Supplier statements"].rows.map((row) => row.map((cell, index) => index === 0 && cell === editingRecord.key ? values.supplier.trim() : cell)),
        },
        "Audit log": {
          ...current["Audit log"],
          rows: [[new Date().toLocaleDateString("en-GB"), `Supplier profile updated · ${values.supplier.trim()}`, profile.name, profile.scope, "Completed"], ...current["Audit log"].rows],
        },
      }));
      setEditingRecord(null);
      setWorkflowDialog(null);
      setToast("Supplier profile updated in this local preview only.");
      return;
    }
    if (workflowDialog === "invoice-payment") {
      const invoiceRows = previewModules.Invoices.rows;
      const invoiceIndex = invoiceRows.findIndex((row) => row[0] === values.invoice);
      if (invoiceIndex < 0) {
        setToast("Choose an invoice that exists in this preview.");
        return;
      }
      const invoice = invoiceRows[invoiceIndex];
      const total = Number(invoice[5].replace(/[^\d.-]/g, ""));
      const paid = Number(invoice[6].replace(/[^\d.-]/g, ""));
      const outstanding = Math.max(total - paid, 0);
      const payment = Number(values.amount);
      if (!Number.isFinite(payment) || payment <= 0) {
        setToast("Enter a payment greater than zero.");
        return;
      }
      if (payment > outstanding) {
        setToast(`Payment exceeds the preview invoice balance of ${money(outstanding)}.`);
        return;
      }
      const newPaid = paid + payment;
      const newOutstanding = Math.max(total - newPaid, 0);
      const status = newOutstanding === 0 ? "Paid" : "Partially paid";
      setPreviewModules((current) => ({
        ...current,
        Invoices: {
          ...current.Invoices,
          rows: current.Invoices.rows.map((row, index) => index === invoiceIndex
            ? row.map((cell, cellIndex) => cellIndex === 4 ? status : cellIndex === 6 ? money(newPaid) : cellIndex === 7 ? money(newOutstanding) : cell)
            : row),
        },
        Customers: {
          ...current.Customers,
          rows: current.Customers.rows.map((row) => row[0] === invoice[1]
            ? row.map((cell, cellIndex) => cellIndex === 2 && newOutstanding === 0
              ? String(Math.max(Number(cell) - 1, 0))
              : cellIndex === 3 ? money(Math.max(Number(cell.replace(/[^\d.-]/g, "")) - payment, 0))
                : cell)
            : row),
        },
        "Customer statements": {
          ...current["Customer statements"],
          rows: current["Customer statements"].rows.map((row) => row[0] === invoice[1]
            ? row.map((cell, cellIndex) => cellIndex === 3
              ? money(Number(cell.replace(/[^\d.-]/g, "")) + payment)
              : cellIndex === 4 ? money(Math.max(Number(cell.replace(/[^\d.-]/g, "")) - payment, 0))
                : cell)
            : row),
        },
      }));
    }
    if (workflowDialog === "bill-payment" && billPaymentKey) {
      const billIndex = previewModules["Bills & expenses"].rows.findIndex((row) => `${row[0]}|${row[2]}` === billPaymentKey);
      if (billIndex < 0) {
        setToast("The selected supplier bill is no longer available in this preview.");
        return;
      }
      const bill = previewModules["Bills & expenses"].rows[billIndex];
      const amount = Number(values.amount);
      const paid = Number(bill[5].replace(/[^\d.-]/g, ""));
      const outstanding = Number(bill[6].replace(/[^\d.-]/g, ""));
      if (!Number.isFinite(amount) || amount <= 0 || amount > outstanding) {
        setToast(`Enter a payment greater than zero and no more than the outstanding ${money(outstanding)}.`);
        return;
      }
      const nextPaid = paid + amount;
      const nextOutstanding = Math.max(outstanding - amount, 0);
      setPreviewModules((current) => ({
        ...current,
        "Bills & expenses": {
          ...current["Bills & expenses"],
          rows: current["Bills & expenses"].rows.map((row, index) => index === billIndex
            ? row.map((cell, cellIndex) => cellIndex === 3 ? nextOutstanding === 0 ? "Paid" : "Partially paid"
              : cellIndex === 5 ? money(nextPaid)
                : cellIndex === 6 ? money(nextOutstanding)
                  : cell)
            : row),
        },
        Suppliers: {
          ...current.Suppliers,
          rows: current.Suppliers.rows.map((row) => row[0] === bill[0]
            ? row.map((cell, cellIndex) => cellIndex === 2 && nextOutstanding === 0
              ? String(Math.max(Number(cell) - 1, 0))
              : cellIndex === 3 ? money(Math.max(Number(cell.replace(/[^\d.-]/g, "")) - amount, 0))
                : cell)
            : row),
        },
        "Supplier statements": {
          ...current["Supplier statements"],
          rows: current["Supplier statements"].rows.map((row) => row[0] === bill[0]
            ? row.map((cell, cellIndex) => cellIndex === 3
              ? money(Number(cell.replace(/[^\d.-]/g, "")) + amount)
              : cellIndex === 4 ? money(Math.max(Number(cell.replace(/[^\d.-]/g, "")) - amount, 0))
                : cell)
            : row),
        },
      }));
    }
    const statusOverride = workflowDialog === "subscription-verify"
      ? values.decision === "Verified" ? "Active" : values.decision
      : undefined;
    if (workflowDialog === "petty-expense" && Number(values.amount) > pettyCashBalance) {
      setToast(`This expense exceeds the available petty cash balance of ${money(pettyCashBalance)}.`);
      return;
    }
    if (workflowDialog === "cash-count" && Number(values.expected) !== Number(values.counted)) {
      addWorkflowRow(workflowDialog, values, "Variance · needs review");
    } else if (workflowDialog === "petty-verify" && Number(values.expected) !== Number(values.counted)) {
      addWorkflowRow(workflowDialog, values, "Variance · needs review");
    } else {
      addWorkflowRow(workflowDialog, values, statusOverride);
    }
    if (workflowDialog === "petty-expense") setPettyCashBalance((balance) => balance - Number(values.amount));
    if (workflowDialog === "petty-allocation" || workflowDialog === "petty-replenishment") {
      setPettyCashBalance((balance) => balance + Number(values.amount));
    }
    setEditingRecord(null);
    setBillPaymentKey(null);
    setWorkflowDialog(null);
    setToast("Saved in this local preview only. Nothing was uploaded or posted to the ledger.");
  }

  async function importCsvFile(file: File, accountName = "Imported bank account") {
    if (file.size > 5 * 1024 * 1024) {
      setToast("Choose a CSV smaller than 5 MB.");
      return;
    }
    const lines = (await file.text()).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length < 2) {
      setToast("The CSV must include a header row and at least one transaction.");
      return;
    }
    const cells = (line: string) => line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((cell) => cell.trim().replace(/^"|"$/g, ""));
    const headers = cells(lines[0]).map((header) => header.toLowerCase());
    const dateIndex = headers.findIndex((header) => header.includes("date"));
    const descriptionIndex = headers.findIndex((header) => header.includes("description") || header.includes("details") || header.includes("payee"));
    const amountIndex = headers.findIndex((header) => header.includes("amount") || header.includes("withdrawal") || header.includes("deposit"));
    if (dateIndex < 0 || descriptionIndex < 0 || amountIndex < 0) {
      setToast("CSV needs date, description/details, and amount columns.");
      return;
    }
    const refIndex = headers.findIndex((header) => header.includes("reference"));
    const parsed = lines.slice(1).map((line, index) => {
      const values = cells(line);
      const amountValue = Number(values[amountIndex]?.replace(/[,\s]/g, ""));
      return { values, amountValue, line: index + 2 };
    });
    const invalidRow = parsed.find(({ values, amountValue }) => !values[dateIndex] || !values[descriptionIndex] || !Number.isFinite(amountValue) || amountValue === 0);
    if (invalidRow) {
      setToast(`CSV row ${invalidRow.line} has a missing date/description or invalid amount. No rows were imported.`);
      return;
    }
    const knownReferences = new Set((previewModules["Bank book"]?.rows ?? []).map((row) => row[1].toLowerCase()));
    const seenReferences = new Set<string>();
    const imported = parsed.map(({ values, amountValue }, index) => {
      const reference = refIndex >= 0 ? values[refIndex] : "";
      const duplicate = Boolean(reference && seenReferences.has(reference.toLowerCase()));
      if (reference) seenReferences.add(reference.toLowerCase());
      const matched = Boolean(reference && knownReferences.has(reference.toLowerCase()));
      return [
        values[dateIndex],
        values[descriptionIndex],
        reference || `CSV-${index + 1}`,
        duplicate ? "Duplicate" : matched ? "Matched" : "For review",
        money(Math.abs(amountValue)),
      ];
    });
    setPreviewModules((current) => ({
      ...current,
      "Bank reconciliation": {
        columns: moduleRows["Bank reconciliation"].columns,
        rows: [...imported, ...current["Bank reconciliation"].rows],
      },
      "Audit log": {
        ...current["Audit log"],
        rows: [[new Date().toLocaleDateString("en-GB"), `Bank statement imported · ${accountName}`, profile.name, profile.scope, "Completed"], ...current["Audit log"].rows],
      },
    }));
    setToast(`Imported ${imported.length} statement row${imported.length === 1 ? "" : "s"} into this preview for review.`);
  }

  function handleRowAction(row: string[]) {
    const actionLabel = rowActionText(activePage, row, profile.title);
    if (activePage === "Approval queue" && actionLabel === "Approve") {
      setPreviewModules((current) => ({
        ...current,
        "Approval queue": {
          ...current["Approval queue"],
          rows: current["Approval queue"].rows.map((entry) => entry[0] === row[0]
            ? entry.map((cell, index) => index === 3 ? "Approved" : cell)
            : entry),
        },
        "Journal entries": {
          ...current["Journal entries"],
          rows: current["Journal entries"].rows.map((entry) => entry[0] === row[0]
            ? entry.map((cell, index) => index === 3 ? "Approved" : cell)
            : entry),
        },
        "Audit log": {
          ...current["Audit log"],
          rows: [[new Date().toLocaleDateString("en-GB"), `Journal approved · ${row[0]}`, profile.name, profile.scope, "Completed"], ...current["Audit log"].rows],
        },
      }));
      setToast(`${row[0]} approved in this preview.`);
      return;
    }
    if (actionLabel === "Deactivate" || actionLabel === "Activate") {
      const statusIndex = previewModules[activePage].columns.findIndex((column) => column.toLowerCase().includes("status"));
      setPreviewModules((current) => ({
        ...current,
        [activePage]: {
          ...current[activePage],
          rows: current[activePage].rows.map((entry) => entry[0] === row[0]
            ? entry.map((cell, index) => index === statusIndex ? actionLabel === "Deactivate" ? "Inactive" : "Active" : cell)
            : entry),
        },
      }));
      setToast(`${row[0]} marked ${actionLabel === "Deactivate" ? "inactive" : "active"} in this preview.`);
      return;
    }
    if (actionLabel === "Verify payment") {
      setWorkflowInitialValues({ branch: row[0], reference: row[0] });
      setWorkflowDialog("subscription-verify");
      return;
    }
    if (actionLabel === "Restore access") {
      setPreviewModules((current) => ({
        ...current,
        Subscriptions: {
          ...current.Subscriptions,
          rows: current.Subscriptions.rows.map((entry) => entry[0] === row[0]
            ? entry.map((cell, index) => index === 3 ? "Active" : cell)
            : entry),
        },
      }));
      setToast(`${row[0]} access restored in this preview. Production access control must be enforced by the API.`);
      return;
    }
    if (actionLabel === "Edit customer") {
      setEditingRecord({ page: "Customers", key: row[0] });
      setWorkflowInitialValues({
        customer: row[0],
        phone: row[1] === "—" ? "" : row[1],
        creditLimit: String(Number(row[4]?.replace(/[^\d.-]/g, "") ?? "0")),
      });
      setWorkflowDialog("customer-edit");
      return;
    }
    if (actionLabel === "Edit supplier") {
      setEditingRecord({ page: "Suppliers", key: row[0] });
      setWorkflowInitialValues({ supplier: row[0], phone: row[1] === "—" ? "" : row[1] });
      setWorkflowDialog("supplier-edit");
      return;
    }
    if (activePage === "Bills & expenses" && actionLabel === "Record payment") {
      setBillPaymentKey(`${row[0]}|${row[2]}`);
      setWorkflowInitialValues({
        supplier: row[0],
        amount: String(Number(row[6]?.replace(/[^\d.-]/g, "") ?? "0")),
        date: toLocalDateInputValue(),
      });
      setWorkflowDialog("bill-payment");
      return;
    }
    if (activePage === "Invoices" && rowActionText(activePage, row, profile.title) === "Record payment") {
      setWorkflowInitialValues({ invoice: row[0] });
      setWorkflowDialog("invoice-payment");
      return;
    }
    if (activePage === "Invoices" && actionLabel === "Send invoice") {
      setPreviewModules((current) => ({
        ...current,
        Invoices: {
          ...current.Invoices,
          rows: current.Invoices.rows.map((entry) => entry[0] === row[0]
            ? entry.map((cell, index) => index === 4 ? "Awaiting payment" : cell)
            : entry),
        },
        "Sales journal": {
          ...current["Sales journal"],
          rows: current["Sales journal"].rows.map((entry) => entry[0] === row[0]
            ? entry.map((cell, index) => index === 3 ? "Awaiting payment" : cell)
            : entry),
        },
        "Audit log": {
          ...current["Audit log"],
          rows: [[new Date().toLocaleDateString("en-GB"), `Invoice sent · ${row[0]}`, profile.name, profile.scope, "Completed"], ...current["Audit log"].rows],
        },
      }));
      setToast(`${row[0]} marked as sent in this preview.`);
      return;
    }
    if (activePage === "Cash book" && role === "Cashier" && actionLabel === "Print receipt") {
      window.print();
      setToast(`Print view opened for ${row[0]}.`);
      return;
    }
    if (activePage === "Invoices" && actionLabel === "Print invoice") {
      window.print();
      setToast(`Print view opened for ${row[0]}.`);
      return;
    }
    if (activePage === "Journal entries") {
      const currentStatus = row[3]?.toLowerCase() ?? "";
      const nextStatus = currentStatus.includes("draft")
        ? "Pending approval"
        : currentStatus.includes("pending")
          ? "Approved"
          : currentStatus.includes("approved") && (role === "Branch Admin" || role === "Accountant")
            ? "Posted"
            : "";
      if (!nextStatus) {
        setToast(currentStatus.includes("posted") ? "Posted entries are immutable; use a reversing or adjusting entry." : "This role cannot advance the journal entry to its next state.");
        return;
      }
      setPreviewModules((current) => ({
        ...current,
        "Journal entries": {
          ...current["Journal entries"],
          rows: current["Journal entries"].rows.map((entry) => entry[0] === row[0] ? entry.map((cell, index) => index === 3 ? nextStatus : cell) : entry),
        },
      }));
      setToast(`Journal preview advanced to ${nextStatus}. No ledger balances were changed.`);
      return;
    }
    if (activePage === "Month-end close") {
      if (row[2] === "Completed") {
        setToast("This checklist item is already complete.");
        return;
      }
      setPreviewModules((current) => ({
        ...current,
        "Month-end close": {
          ...current["Month-end close"],
          rows: current["Month-end close"].rows.map((entry) => entry[0] === row[0] ? entry.map((cell, index) => index === 2 ? "Completed" : cell) : entry),
        },
      }));
      setToast("Checklist item marked complete in this preview.");
      return;
    }
    if (activePage === "Bank reconciliation" && row[3] !== "Matched") {
      setPreviewModules((current) => ({
        ...current,
        "Bank reconciliation": {
          ...current["Bank reconciliation"],
          rows: current["Bank reconciliation"].rows.map((entry) => entry[0] === row[0] ? entry.map((cell, index) => index === 3 ? "Matched" : cell) : entry),
        },
      }));
      setToast("Statement row matched in this preview.");
      return;
    }
    setToast(`${row[0]} opened in read-only preview.`);
  }

  function savePreviewItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const unitPrice = Number(amount);
    const numericQuantity = Number(quantity);
    const discountAmount = Number(discount);
    const lineSubtotal = Math.max(unitPrice * numericQuantity - discountAmount, 0);
    const lineVat = Math.round((lineSubtotal * (getVatRatePercent() ?? 18) / 100 + Number.EPSILON) * 100) / 100;
    const numericAmount = dialog === "invoice" ? Math.round((lineSubtotal + lineVat + Number.EPSILON) * 100) / 100 : unitPrice;
    if (!description.trim() || description.trim().length > 150) {
      setFormError("Add a description of 1–150 characters.");
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !Number.isInteger(numericAmount * 100)) {
      setFormError("Enter an amount greater than zero with no more than 2 decimal places.");
      return;
    }
    if (dialog === "invoice" && (!Number.isFinite(numericQuantity) || numericQuantity <= 0 || !Number.isInteger(numericQuantity * 100))) {
      setFormError("Quantity must be greater than zero with no more than 2 decimal places.");
      return;
    }
    if (dialog === "invoice" && (!Number.isFinite(discountAmount) || discountAmount < 0 || discountAmount > unitPrice * numericQuantity)) {
      setFormError("Discount must be zero or more and cannot exceed the line subtotal.");
      return;
    }
    if (dialog === "invoice" && !customer.trim()) {
      setFormError("Enter a customer name.");
      return;
    }
    if (dialog === "invoice" && !previewModules.Customers.rows.some((row) => row[0] === customer.trim())) {
      setFormError("Select an existing customer before creating an invoice.");
      return;
    }

    const isInvoice = dialog === "invoice";
    const isSale = dialog === "sale";
    if (isInvoice && invoiceType === "Credit" && !dueDate) {
      setFormError("Choose an invoice due date.");
      return;
    }
    if (isInvoice && invoiceType === "Credit") {
      const customerRow = previewModules.Customers.rows.find((row) => row[0] === customer.trim());
      const creditLimit = Number(customerRow?.[4]?.replace(/[^\d.-]/g, "") ?? "0");
      const outstanding = Number(customerRow?.[3]?.replace(/[^\d.-]/g, "") ?? "0");
      if (creditLimit > 0 && outstanding + numericAmount > creditLimit) {
        setFormError(`This invoice exceeds the customer’s available credit of ${money(Math.max(creditLimit - outstanding, 0))}.`);
        return;
      }
    }
    const invoiceReference = `INV-${new Date().getFullYear()}-${String(49 + previewModules.Invoices.rows.length - moduleRows.Invoices.rows.length).padStart(3, "0")}`;
    const issueDate = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    const newItem: ActivityItem = {
      id: isInvoice ? invoiceReference : `DEMO-${Date.now().toString().slice(-5)}`,
      title: isInvoice ? `Invoice created · ${description.trim()}` : description.trim(),
      detail: isInvoice
        ? `${customer.trim()} · ${invoiceType === "Credit" ? `Due ${dueDate}` : "Cash invoice"}`
        : isSale
          ? "Cash sale · Draft preview"
          : "Added in local preview",
      category: isInvoice || isSale ? "Sales" : "Branch operations",
      date: "Just now",
      amount: numericAmount,
      direction: isInvoice || isSale ? "in" : "out",
      status: isInvoice && invoiceType === "Cash" ? "Paid · preview only" : "Draft · preview only",
      kind: isInvoice ? "Invoice" : isSale ? "Payment" : "Expense",
    };
    setActivity((current) => [newItem, ...current]);
    if (isInvoice) {
      const invoiceStatus = invoiceType === "Cash" ? "Paid" : "Draft";
      const paidAmount = invoiceType === "Cash" ? numericAmount : 0;
      const invoiceRow = [
        invoiceReference,
        customer.trim(),
        issueDate,
        invoiceType === "Credit" ? dueDate : "—",
        invoiceStatus,
        money(numericAmount),
        money(paidAmount),
        money(numericAmount - paidAmount),
      ];
      const salesRow = [invoiceReference, customer.trim(), issueDate, invoiceStatus, money(numericAmount)];
      const auditRow = [issueDate, "Invoice created · preview", profile.name, profile.scope, "Completed"];
      setPreviewModules((current) => ({
        ...current,
        Invoices: { ...current.Invoices, rows: [invoiceRow, ...current.Invoices.rows] },
        "Sales journal": { ...current["Sales journal"], rows: [salesRow, ...current["Sales journal"].rows] },
        "Audit log": { ...current["Audit log"], rows: [auditRow, ...current["Audit log"].rows] },
      }));
    }
    setDialog(null);
    setFormError("");
    setToast("Added to this preview only. Nothing was posted to the ledger or saved to a server.");
    setActivePage("Dashboard");
  }

  function exportPreview(page = activePage, format: "csv" | "print" = "csv", suppliedRows?: string[][]) {
    if (format === "print") {
      window.print();
      setToast(`Print view opened for ${page}. Preview figures are not official financial records.`);
      return;
    }
    const data = previewModules[page];
    if (!data && !suppliedRows) {
      setToast(`No preview rows are available to export for ${page}.`);
      return;
    }
    const csvRows = suppliedRows ?? [data?.columns ?? [], ...(data?.rows ?? [])];
    const csv = csvRows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${page.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-preview.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setToast(`${page} preview CSV downloaded. It contains sample data only.`);
  }

  function handleAuthenticated(resp: AuthTokensResponse) {
    setAuthUser(resp.user);
    setAuthTenant(resp.tenant);
    setActivePage("Dashboard");
    setSearch("");
    setMobileNavOpen(false);
    setSearchOpen(false);
    setNotificationsOpen(false);
    setDialog(null);
    setWorkflowDialog(null);
    setEditingRecord(null);
    setBillPaymentKey(null);
    setToast(`Signed in as ${resp.user.email} (${mapApiRoleToUserRole(resp.user.role)})`);
  }

  async function handleSignOut() {
    const { refreshToken } = getStoredTokens();
    clearStoredTokens();
    if (refreshToken) {
      try {
        await logoutSession(refreshToken);
      } catch {
        // Local tokens are already cleared even if backend is unreachable.
      }
    }
    setAuthUser(null);
    setAuthTenant(null);
    setActivePage("Dashboard");
    setSearch("");
    setActivity(initialActivity);
    setPreviewModules(moduleRows);
    setPettyCashBalance(35400);
    setDialog(null);
    setWorkflowDialog(null);
    setWorkflowInitialValues({});
    setEditingRecord(null);
    setBillPaymentKey(null);
    setSearchOpen(false);
    setNotificationsOpen(false);
    setToast("");
  }

  const pageData = previewModules[activePage];

  if (checkingSession) {
    return (
      <div className="auth-page" style={{ alignItems: "center", justifyContent: "center" }}>
        <p className="auth-api-note">Verifying session...</p>
      </div>
    );
  }

  if (!signedIn) {
    return <LoginScreen onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className={`workspace${mobileNavOpen ? " workspace-nav-open" : ""}`}>
      {mobileNavOpen && (
        <button
          className="mobile-backdrop"
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <BookOpen size={19} strokeWidth={2.5} />
          </div>
          <div className="brand-name">
            <span>bookkeeper</span>
            <small>FINANCE, IN GOOD ORDER</small>
          </div>
          <button
            type="button"
            className="icon-button sidebar-close"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="workspace-picker">
          <div className="workspace-avatar">{(authTenant?.name ?? profile.workspace).slice(0, 1).toUpperCase()}</div>
          <div className="workspace-details">
            <strong>{authTenant?.name ?? profile.workspace}</strong>
            <span>{role} · {authTenant?.type ?? "tenant"}</span>
          </div>
          <ChevronDown size={16} />
        </div>

        <nav className="main-navigation" aria-label="Main navigation">
          {roleNavigation[role].map((section) => (
            <div className="nav-section" key={section.title}>
              <p className="nav-section-title">{section.title}</p>
              {section.items.map(({ label, icon: Icon }) => (
                <button
                  type="button"
                  className={`nav-link${activePage === label ? " active" : ""}`}
                  key={label}
                  onClick={() => showPage(label)}
                  aria-current={activePage === label ? "page" : undefined}
                >
                  <Icon size={18} strokeWidth={1.8} />
                  <span>{label}</span>
                  {label === "Journal entries" && <span className="nav-count">3</span>}
                  {label === "Approval queue" && <span className="nav-count">2</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><CircleHelp size={17} /></div>
            <div>
              <strong>Need a hand?</strong>
              <span>Visit the help centre</span>
            </div>
            <ArrowRight size={15} />
          </div>
          <button
            className="profile-button"
            type="button"
            aria-label={`Sign out. Signed in as ${authUser?.email ?? profile.name}`}
            onClick={() => { void handleSignOut(); }}
          >
            <div className="profile-avatar">{authUser ? initialsFromEmail(authUser.email) : profile.initials}</div>
            <div className="profile-copy">
              <strong>{authUser?.email ?? profile.name}</strong>
              <span>{role}</span>
            </div>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div className="breadcrumb">
              <span>Workspace</span>
              <span className="breadcrumb-divider">/</span>
              <strong>{activeTitle}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <div className="global-search-wrap">
              <label className="global-search">
                <Search size={17} />
                <input
                  ref={searchInputRef}
                  type="search"
                  placeholder="Search anything"
                  value={search}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(event) => { setSearch(event.target.value); setSearchOpen(true); }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setSearch("");
                      setSearchOpen(false);
                    }
                  }}
                  aria-label="Search customers, invoices and transactions"
                  aria-expanded={searchOpen && Boolean(search.trim())}
                  aria-controls={searchOpen && search.trim() ? "global-search-results" : undefined}
                />
                <kbd>Ctrl K</kbd>
              </label>
              {searchOpen && search.trim() && (
                <div id="global-search-results" className="global-search-results" role="listbox" aria-label="Search results">
                  {searchResults.length ? searchResults.map(({ page, row, rowIndex }) => (
                    <button
                      type="button"
                      role="option"
                      key={`${page}-${rowIndex}`}
                      onClick={() => {
                        showPage(page);
                        setSearch("");
                        setSearchOpen(false);
                      }}
                    >
                      <span><strong>{row[0]}</strong><small>{row.slice(1, 3).join(" · ")}</small></span>
                      <em>{page}</em>
                    </button>
                  )) : <p>No matching records in the pages available to this role.</p>}
                </div>
              )}
            </div>
            <button
              type="button"
              className="role-switch-trigger"
              onClick={() => { void handleSignOut(); }}
            >
              <span className="profile-avatar small">{authUser ? initialsFromEmail(authUser.email) : profile.initials}</span>
              <span>Sign out</span>
              <LogOut size={14} />
            </button>
            <div className="notification-wrap">
              <button
                type="button"
                className="icon-button notification-button"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((open) => !open)}
              >
                <Bell size={18} />
                <span className="notification-dot" />
              </button>
              {notificationsOpen && (
                <div className="notification-popover">
                  <strong>You’re all caught up</strong>
                  <p>New approvals and account alerts will appear here.</p>
                </div>
              )}
            </div>
            <ApiStatusBadge />
            <div className="topbar-divider" />
            <div className="topbar-profile">
              <div className="profile-avatar small">{profile.initials}</div>
              <div className="profile-copy top-profile-copy">
                <strong>{profile.name}</strong>
                <span>{profile.title}</span>
              </div>
              <ChevronDown size={15} />
            </div>
          </div>
        </header>

        <div className="page-content">
          <div className="preview-notice">
            <Sparkles size={15} />
            <span><strong>Role preview</strong> · sample data only; no authentication or accounting API is connected</span>
            <button type="button" aria-label="Dismiss preview notice" onClick={(event) => event.currentTarget.parentElement?.remove()}>
              <X size={15} />
            </button>
          </div>

          {activePage === "Dashboard" && isPlatformRole ? (
            <ManagementDashboard role={role} onNavigate={showPage} />
          ) : activePage === "Dashboard" ? (
            <>
              <section className="page-heading">
                <div>
                  <div className="eyebrow"><span className="live-dot" /> {formatDashboardDate()}</div>
                  <h1>Good morning, {profile.name.split(" ")[0]} <span className="wave">✦</span></h1>
                  <p>{isCashier
                    ? "Keep today’s receipts, payments and cash closing in view."
                    : isSalesperson
                      ? "Stay on top of customer invoices and sales today."
                      : isViewer
                        ? "A clear view of branch performance, without edit controls."
                        : role === "Accountant"
                          ? "Review journals, reconciliations and branch balances."
                          : "Here’s what’s happening with your business today."}</p>
                </div>
                <div className="heading-actions">
                  <span className="branch-context"><Building2 size={16} /> {profile.scope}</span>
                  {(role === "Branch Admin" || isSalesperson) && (
                    <button className="button button-primary" type="button" onClick={() => openAction("invoice")}>
                      <Plus size={17} /> New invoice
                    </button>
                  )}
                  {role === "Accountant" && (
                    <button className="button button-primary" type="button" onClick={() => showPage("Journal entries")}>
                      <BookOpen size={16} /> Journal queue
                    </button>
                  )}
                  {isCashier && (
                    <button className="button button-primary" type="button" onClick={() => startWorkflow("cash-receipt")}>
                      <Plus size={17} /> Record receipt
                    </button>
                  )}
                </div>
              </section>

              <section className="metrics-grid" aria-label="Business summary">
                {isCashier ? (
                  <>
                    <MetricCard label="Cash on hand" amount={money(248500)} change="Main cash book" icon={Wallet} iconTone="mint" />
                    <MetricCard label="Receipts today" amount={money(125000)} change="6 cash receipts" icon={ArrowDownLeft} iconTone="lavender" />
                    <MetricCard label="Payments today" amount={money(18750)} change="3 cash payments" icon={ArrowUpRight} iconTone="peach" />
                    <MetricCard label="Cash closing" amount="To verify" change="End-of-day count pending" icon={Check} iconTone="rose" alert />
                  </>
                ) : isSalesperson ? (
                  <>
                    <MetricCard label="Sales this month" amount={money(1842300)} change="126 invoices issued" icon={ShoppingBag} iconTone="mint" trend="up" />
                    <MetricCard label="Outstanding invoices" amount={money(612450)} change="12 customers to follow up" icon={FileText} iconTone="lavender" />
                    <MetricCard label="Payments received" amount={money(684000)} change="This week" icon={ArrowDownLeft} iconTone="peach" />
                    <MetricCard label="Overdue invoices" amount="3 to follow up" change="Customer reminders may help" icon={Activity} iconTone="rose" alert />
                  </>
                ) : (
                  <>
                    <MetricCard label="Cash & bank" amount={money(2373450)} change="Across 3 accounts" icon={Wallet} iconTone="mint" trend="up" />
                    <MetricCard label="Outstanding invoices" amount={money(612450)} change="12 invoices to collect" icon={FileText} iconTone="lavender" />
                    <MetricCard label="To be paid" amount={money(184200)} change="8 bills due this month" icon={CreditCard} iconTone="peach" />
                    <MetricCard label="Overdue" amount={money(76800)} change="3 invoices need attention" icon={Activity} iconTone="rose" alert />
                  </>
                )}
              </section>

              {!isViewer && (
                <section className="quick-actions" aria-label="Quick actions">
                  <span className="quick-label">Quick actions</span>
                  {role === "Branch Admin" && (
                    <>
                      <button type="button" className="quick-action" onClick={() => startWorkflow("cash-sale")}>
                        <span className="quick-icon green"><ArrowDownLeft size={17} /></span>
                        <span>Record a sale</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => openAction("expense")}>
                        <span className="quick-icon orange"><ArrowUpRight size={17} /></span>
                        <span>Add an expense</span>
                      </button>
                      <button type="button" className="quick-action quick-report" onClick={() => showPage("Reports")}>
                        <span className="quick-icon violet"><FileBarChart size={17} /></span>
                        <span>View reports</span>
                      </button>
                    </>
                  )}
                  {role === "Accountant" && (
                    <>
                      <button type="button" className="quick-action" onClick={() => startWorkflow("journal-entry")}>
                        <span className="quick-icon green"><BookOpen size={17} /></span>
                        <span>Create journal entry</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => showPage("Bank reconciliation")}>
                        <span className="quick-icon blue"><Building2 size={17} /></span>
                        <span>Reconcile bank</span>
                      </button>
                      <button type="button" className="quick-action quick-report" onClick={() => showPage("Reports")}>
                        <span className="quick-icon violet"><FileBarChart size={17} /></span>
                        <span>View reports</span>
                      </button>
                    </>
                  )}
                  {isCashier && (
                    <>
                      <button type="button" className="quick-action" onClick={() => startWorkflow("cash-sale")}>
                        <span className="quick-icon blue"><ShoppingBag size={17} /></span>
                        <span>Record cash sale</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => startWorkflow("cash-receipt")}>
                        <span className="quick-icon green"><ArrowDownLeft size={17} /></span>
                        <span>Record cash receipt</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => startWorkflow("cash-payment")}>
                        <span className="quick-icon orange"><ArrowUpRight size={17} /></span>
                        <span>Record cash payment</span>
                      </button>
                    </>
                  )}
                  {isSalesperson && (
                    <>
                      <button type="button" className="quick-action" onClick={() => openAction("invoice")}>
                        <span className="quick-icon blue"><FileText size={17} /></span>
                        <span>Create invoice</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => startWorkflow("credit-sale")}>
                        <span className="quick-icon green"><ArrowDownLeft size={17} /></span>
                        <span>Record a sale</span>
                      </button>
                      <button type="button" className="quick-action quick-report" onClick={() => showPage("Customers")}>
                        <span className="quick-icon violet"><UsersRound size={17} /></span>
                        <span>Customer statements</span>
                      </button>
                    </>
                  )}
                </section>
              )}

              {(isCashier || isSalesperson) && (
                <RoleFocusPanel role={role} onOpen={() => showPage(isCashier ? "Cash book" : "Sales journal")} />
              )}

              {!isCashier && !isSalesperson && <section className="dashboard-grid">
                <article className="card cashflow-card">
                  <div className="card-heading">
                    <div>
                      <span className="section-kicker">CASH FLOW</span>
                      <h2>Income & expenses</h2>
                    </div>
                    <label className="period-select">
                      <CalendarDays size={15} />
                      <select aria-label="Select chart period" value={period} onChange={(event) => setPeriod(event.target.value)}>
                        <option>This month</option>
                        <option>Last 6 months</option>
                        <option>This year</option>
                      </select>
                      <ChevronDown size={14} />
                    </label>
                  </div>
                  <div className="chart-summary">
                    <div>
                      <span className="summary-label">Income</span>
                      <strong>{money(1842300)}</strong>
                      <span className="positive-change"><ArrowUpRight size={13} /> 8.4% <span>vs last month</span></span>
                    </div>
                    <div>
                      <span className="summary-label">Expenses</span>
                      <strong>{money(388700)}</strong>
                      <span className="neutral-change"><span>On track this month</span></span>
                    </div>
                    <div className="chart-legend">
                      <span><i className="legend-income" /> Income</span>
                      <span><i className="legend-expense" /> Expenses</span>
                    </div>
                  </div>
                  <div className="chart" role="img" aria-label={`Income and expenses for ${period.toLowerCase()}`}>
                    <div className="chart-axis">
                      <span>2.0m</span><span>1.5m</span><span>1.0m</span><span>0.5m</span><span>0</span>
                    </div>
                    <div className="chart-plot">
                      <div className="chart-grid-lines"><i /><i /><i /><i /><i /></div>
                      <div className="chart-bars">
                        {chartData.map((month) => (
                          <div className="bar-column" key={month.label}>
                            <div className="bar-pair">
                              <span className="bar income-bar" style={{ height: `${month.income}%` }} />
                              <span className="bar expense-bar" style={{ height: `${month.expenses}%` }} />
                            </div>
                            <span className="bar-label">{month.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </article>

                <article className="card accounts-card">
                  <div className="card-heading">
                    <div>
                      <span className="section-kicker">YOUR MONEY</span>
                      <h2>Accounts & balances</h2>
                    </div>
                    <button className="icon-button subtle-button" type="button" aria-label="Open chart of accounts" onClick={() => showPage("Chart of accounts")}>
                      <MoreHorizontal size={19} />
                    </button>
                  </div>
                  <div className="account-list">
                    {accounts.map(({ name, number, balance, tone, icon: Icon }) => (
                      <div className={`account-item ${tone}`} key={name}>
                        <div className="account-icon"><Icon size={18} /></div>
                        <div className="account-copy">
                          <strong>{name}</strong>
                          <span>{number}</span>
                        </div>
                        <div className="account-balance">
                          <strong>{money(balance)}</strong>
                          <span>Available balance</span>
                        </div>
                        <button className="account-menu" type="button" aria-label={`Open ${name} details`} onClick={() => showPage(name.toLowerCase().includes("petty") ? "Petty cash" : "Bank book")}>
                          <MoreHorizontal size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button className="text-link account-link" type="button" onClick={() => showPage("Chart of accounts")}>
                    View all accounts <ArrowRight size={15} />
                  </button>
                </article>
              </section>}

              <section className="card activity-card">
                <div className="activity-heading">
                  <div>
                    <span className="section-kicker">{isCashier ? "CASH BOOK" : isSalesperson ? "SALES JOURNAL" : "YOUR BOOKS, UP TO DATE"}</span>
                    <h2>{isCashier ? "Cash activity" : isSalesperson ? "Sales activity" : "Recent activity"}</h2>
                  </div>
                  <div className="activity-tools">
                    <label className="table-search">
                      <Search size={15} />
                      <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Filter activity"
                        aria-label="Filter recent activity"
                      />
                    </label>
                    <label className="activity-filter-control">
                      <SlidersHorizontal size={15} />
                      <select value={activityStatusFilter} onChange={(event) => setActivityStatusFilter(event.target.value)} aria-label="Filter activity by status">
                        <option>All activity</option>
                        <option>Completed</option>
                        <option>Needs attention</option>
                      </select>
                    </label>
                    <button className="button button-quiet" type="button" onClick={() => showPage(isCashier ? "Cash book" : isSalesperson ? "Sales journal" : "Journal entries")}>
                      See all <ArrowRight size={15} />
                    </button>
                  </div>
                </div>
                <ActivityTable items={roleActivity.slice(0, 5)} />
                {roleActivity.length === 0 && (
                  <div className="empty-search">
                    <Search size={19} />
                    <strong>No matching activity</strong>
                    <span>Try another name, reference or status.</span>
                  </div>
                )}
              </section>

              <footer className="page-footer">
                <span><ShieldCheck size={14} /> Your financial records stay private to this branch</span>
                <span>Book-Keeper · {profile.title} preview</span>
              </footer>
            </>
          ) : activePage === "Reports" ? (
            <ReportsPage role={role} dataByModule={previewModules} onExport={exportPreview} />
          ) : (
            <ModulePage
              title={activePage}
              description={pageDescriptions[activePage] ?? "Manage your branch workspace and team."}
              data={pageData}
              roleTitle={profile.title}
              workspaceName={profile.workspace}
              actions={getPageActions(activePage, role)}
              onAction={startWorkflow}
              onRowAction={handleRowAction}
              onExport={exportPreview}
            />
          )}
        </div>
      </main>

      {dialog && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDialog(null);
        }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <div className="modal-heading">
              <div>
                <span className="section-kicker">{dialog === "expense" ? "BRANCH OPERATIONS" : "SALES"}</span>
                <h2 id="modal-title">
                  {dialog === "invoice" ? "Create an invoice" : dialog === "sale" ? "Record a sale" : "Record an expense"}
                </h2>
              </div>
              <button type="button" className="icon-button" aria-label="Close dialog" onClick={() => setDialog(null)}>
                <X size={19} />
              </button>
            </div>
            <p className="modal-description">
              {dialog === "invoice"
                ? `Add a draft invoice to this preview. VAT is calculated at ${invoiceVatRate}% per line.`
                : "Capture a draft entry for the selected branch."}
            </p>
            <form onSubmit={savePreviewItem}>
              {dialog === "invoice" && (
                <label className="form-field">
                  <span>Customer</span>
                  <select value={customer} onChange={(event) => setCustomer(event.target.value)} required autoFocus>
                    <option value="" disabled>Select a customer</option>
                    {previewModules.Customers.rows.map((row) => <option key={row[0]}>{row[0]}</option>)}
                  </select>
                </label>
              )}
              {dialog === "invoice" && (
                <div className="form-row">
                  <label className="form-field">
                    <span>Invoice type</span>
                    <select value={invoiceType} onChange={(event) => setInvoiceType(event.target.value)}>
                      <option>Credit</option>
                      <option>Cash</option>
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Quantity</span>
                    <input type="number" min="0.01" step="0.01" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
                  </label>
                </div>
              )}
              <label className="form-field">
                <span>{dialog === "invoice" ? "Item or service" : dialog === "sale" ? "Sale description" : "What was this for?"}</span>
                <input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder={dialog === "invoice" ? "e.g. Monthly service" : dialog === "sale" ? "e.g. Counter sale" : "e.g. Office supplies"}
                  autoFocus={dialog !== "invoice"}
                />
              </label>
              <div className="form-row">
                <label className="form-field">
                  <span>{dialog === "invoice" ? "Unit price (LKR)" : "Amount (LKR)"}</span>
                  <input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" />
                </label>
                {dialog === "invoice" ? (
                  <label className="form-field">
                    <span>Discount (LKR)</span>
                    <input type="number" min="0" step="0.01" value={discount} onChange={(event) => setDiscount(event.target.value)} />
                  </label>
                ) : (
                  <label className="form-field">
                    <span>Account</span>
                    <select defaultValue="Cash on hand">
                      <option>Cash on hand</option>
                      <option>Commercial Bank</option>
                      <option>Petty cash</option>
                    </select>
                  </label>
                )}
              </div>
              {dialog === "invoice" && (
                <>
                  {invoiceType === "Credit" && (
                    <label className="form-field">
                      <span>Payment due date</span>
                      <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
                    </label>
                  )}
                  <p className="invoice-total-preview">
                    Subtotal: <strong>{money(invoiceSubtotal)}</strong>
                    <span>VAT ({invoiceVatRate}% per line): {money(invoiceVat)}</span>
                    <span>Invoice total: <strong>{money(invoiceTotal)}</strong></span>
                  </p>
                </>
              )}
              {formError && <p className="form-error" role="alert">{formError}</p>}
              <div className="preview-warning">
                <ShieldCheck size={16} />
                <span>This preview won’t post to your books or save to a server.</span>
              </div>
              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={() => setDialog(null)}>Cancel</button>
                <button type="submit" className="button button-primary">
                  {dialog === "invoice" ? "Save draft invoice" : dialog === "sale" ? "Save draft sale" : "Save draft expense"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {workflowDialog && (
        <WorkflowDialog
          action={workflowDialog}
          initialValues={workflowInitialValues}
          onClose={() => {
            setWorkflowDialog(null);
            setWorkflowInitialValues({});
            setEditingRecord(null);
            setBillPaymentKey(null);
          }}
          onSubmit={(values, file) => { void saveWorkflowAction(values, file); }}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          <span>{toast}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setToast("")}><X size={15} /></button>
        </div>
      )}
    </div>
  );
}

function RoleFocusPanel({ role, onOpen }: { role: UserRole; onOpen: () => void }) {
  const isCashier = role === "Cashier";
  const highlights = isCashier
    ? [
        { label: "Cash receipts", value: "LKR 125,000.00", status: "6 received" },
        { label: "Cash payments", value: "LKR 18,750.00", status: "3 recorded" },
        { label: "End-of-day count", value: "Not started", status: "Needs attention" },
      ]
    : [
        { label: "Open invoices", value: "12", status: "Across 8 customers" },
        { label: "Part-paid invoices", value: "4", status: "Follow-up due" },
        { label: "Sales this month", value: "LKR 1,842,300.00", status: "126 invoices" },
      ];

  return (
    <section className="card role-focus-panel">
      <div className="role-focus-heading">
        <span className="section-kicker">{isCashier ? "CASH BOOK · TODAY" : "SALES JOURNAL · THIS MONTH"}</span>
        <h2>{isCashier ? "Your cash at a glance" : "Your customer pipeline"}</h2>
        <p>{isCashier
          ? "See the cash activity assigned to you and the next step for closing."
          : "Keep invoices and customer follow-ups moving from one focused view."}</p>
        <button type="button" className="button button-secondary" onClick={onOpen}>
          {isCashier ? "Open cash book" : "Open sales journal"} <ArrowRight size={15} />
        </button>
      </div>
      <div className="role-focus-highlights">
        {highlights.map((item) => (
          <div className="role-focus-highlight" key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
            <small>{item.status}</small>
          </div>
        ))}
      </div>
    </section>
  );
}

function ManagementDashboard({
  role,
  onNavigate,
}: {
  role: UserRole;
  onNavigate: (page: string) => void;
}) {
  const isProductOwner = role === "Product Owner";
  const summary = isProductOwner
    ? [
        { label: "Active firms", amount: "24", change: "Across the platform", icon: Building2, iconTone: "mint" },
        { label: "Active branches", amount: "86", change: "4 need attention", icon: Wallet, iconTone: "lavender" },
        { label: "Platform users", amount: "1,248", change: "1,196 active this month", icon: UsersRound, iconTone: "peach" },
        { label: "System status", amount: "All services up", change: "No critical incidents", icon: ShieldCheck, iconTone: "rose" },
      ]
    : [
        { label: "Businesses", amount: "4", change: "All active", icon: Building2, iconTone: "mint" },
        { label: "Branches", amount: "12", change: "Across 4 businesses", icon: Wallet, iconTone: "lavender" },
        { label: "Team members", amount: "38", change: "3 invitations pending", icon: UsersRound, iconTone: "peach" },
        { label: "Renewals due", amount: "2", change: "Within the next 14 days", icon: CreditCard, iconTone: "rose" },
      ];
  const rows = isProductOwner
    ? [
        ["Serendib Holdings", "4", "12", "Active"],
        ["Lakeside Group", "2", "7", "Active"],
        ["Hill Country Partners", "3", "9", "Review"],
      ]
    : [
        ["Serendib Traders", "Colombo · Main", "31 Dec 2026", "Active"],
        ["Serendib Wholesale", "Kandy · City", "08 Jan 2027", "Active"],
        ["Serendib Services", "Galle · Fort", "10 Dec 2026", "Review"],
      ];

  return (
    <section className="management-dashboard">
      <div className="page-heading management-heading">
        <div>
          <div className="eyebrow"><span className="live-dot" /> {isProductOwner ? "PLATFORM BACKOFFICE" : "SERENDIB HOLDINGS"}</div>
          <h1>{isProductOwner ? "Platform overview" : "Firm overview"}</h1>
          <p>{isProductOwner
            ? "Monitor firms, users and platform health from one secure backoffice."
            : "See how your businesses, branches and subscriptions are doing."}</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button button-secondary" onClick={() => onNavigate(isProductOwner ? "System users" : "Branches")}>
            <UsersRound size={16} /> {isProductOwner ? "Review users" : "View branches"}
          </button>
          <button type="button" className="button button-primary" onClick={() => onNavigate(isProductOwner ? "Firms" : "Businesses")}>
            <Plus size={16} /> {isProductOwner ? "Create firm" : "Create business"}
          </button>
        </div>
      </div>

      <div className="metrics-grid management-metrics" aria-label={isProductOwner ? "Platform summary" : "Firm summary"}>
        {summary.map((item) => (
          <MetricCard key={item.label} {...item} />
        ))}
      </div>

      <div className="management-grid">
        <article className="card management-table-card">
          <div className="card-heading">
            <div>
              <span className="section-kicker">{isProductOwner ? "TENANT HEALTH" : "BUSINESS PORTFOLIO"}</span>
              <h2>{isProductOwner ? "Firm overview" : "Businesses & branches"}</h2>
            </div>
            <button type="button" className="text-link" onClick={() => onNavigate(isProductOwner ? "Firms" : "Businesses")}>
              View all <ArrowRight size={15} />
            </button>
          </div>
          <div className="table-scroll">
            <table className="module-table">
              <thead>
                <tr>
                  <th>{isProductOwner ? "Firm" : "Business"}</th>
                  <th>{isProductOwner ? "Businesses" : "Branch"}</th>
                  <th>{isProductOwner ? "Branches" : "Renewal"}</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row[0]}>
                    {row.map((cell, index) => (
                      <td key={`${row[0]}-${index}`}>{index === row.length - 1 ? <StatusBadge status={cell} /> : cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="demo-footnote"><ShieldCheck size={14} /> Sample portfolio only · tenant data is not connected</p>
        </article>

        <article className="card management-watch-card">
          <div className="card-heading">
            <div>
              <span className="section-kicker">{isProductOwner ? "SYSTEM WATCH" : "SUBSCRIPTION WATCH"}</span>
              <h2>{isProductOwner ? "Needs attention" : "Upcoming renewals"}</h2>
            </div>
            <span className="watch-count">{isProductOwner ? "3" : "2"}</span>
          </div>
          <div className="watch-list">
            {(isProductOwner
              ? [
                  ["User access review", "3 invitations awaiting setup"],
                  ["Branch status", "1 branch has a pending review"],
                  ["Audit activity", "Latest platform events available"],
                ]
              : [
                  ["Colombo · Main", "Annual plan · renews 31 Dec"],
                  ["Kandy · City", "Monthly plan · renews 08 Jan"],
                  ["Galle · Fort", "Payment receipt needs review"],
                ]
            ).map(([title, detail]) => (
              <div className="watch-item" key={title}>
                <span className="watch-dot" />
                <span><strong>{title}</strong><small>{detail}</small></span>
                <ArrowRight size={15} />
              </div>
            ))}
          </div>
          <button type="button" className="button button-secondary management-watch-action" onClick={() => onNavigate(isProductOwner ? "Subscriptions" : "Subscriptions")}>
            {isProductOwner ? "Review subscriptions" : "Manage subscriptions"} <ArrowRight size={15} />
          </button>
        </article>
      </div>
      <p className="demo-footnote"><ShieldCheck size={14} /> Preview data only · role selection here is not a security boundary</p>
    </section>
  );
}

function MetricCard({
  label,
  amount,
  change,
  icon: Icon,
  iconTone,
  trend,
  alert,
}: {
  label: string;
  amount: string;
  change: string;
  icon: LucideIcon;
  iconTone: string;
  trend?: "up";
  alert?: boolean;
}) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <span className={`metric-icon ${iconTone}`}><Icon size={18} strokeWidth={1.9} /></span>
      </div>
      <span className="metric-label">{label}</span>
      <strong className="metric-amount">{amount}</strong>
      <div className={`metric-change${alert ? " metric-alert" : ""}`}>
        {trend && <span className="trend-pill"><ArrowUpRight size={13} /> 6.8%</span>}
        {!trend && alert && <span className="alert-dot" />}
        <span>{change}</span>
      </div>
    </article>
  );
}

function ActivityTable({ items }: { items: ActivityItem[] }) {
  return (
    <div className="table-scroll">
      <table className="activity-table">
        <thead>
          <tr>
            <th scope="col">Activity</th>
            <th scope="col">Category</th>
            <th scope="col">Date</th>
            <th scope="col">Status</th>
            <th scope="col" className="amount-heading">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>
                <div className="activity-name">
                  <span className={`activity-kind ${item.direction}`}>
                    {item.direction === "in" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                  </span>
                  <span><strong>{item.title}</strong><small>{item.detail}</small></span>
                </div>
              </td>
              <td><span className="category-text">{item.category}</span></td>
              <td className="date-cell">{item.date}</td>
              <td><StatusBadge status={item.status} /></td>
              <td className={`amount-cell ${item.direction}`}>{item.direction === "in" ? "+" : "−"}{money(item.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const state = normalized.includes("completed") || normalized.includes("paid") || normalized.includes("matched") || normalized.includes("posted")
    ? "success"
    : normalized.includes("review") || normalized.includes("pending")
      ? "warning"
      : normalized.includes("overdue") || normalized.includes("expired") || normalized.includes("inactive")
        ? "danger"
        : "neutral";
  return <span className={`status-badge ${state}`}><i />{status}</span>;
}

function WorkflowDialog({
  action,
  initialValues,
  onClose,
  onSubmit,
}: {
  action: WorkflowAction;
  initialValues?: Record<string, string>;
  onClose: () => void;
  onSubmit: (values: Record<string, string>, file: File | null) => void;
}) {
  const spec = workflowSpecs[action];
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(spec.fields.filter((field) => field.type === "date").map((field) => [field.key, toLocalDateInputValue()])),
    ...initialValues,
  }));
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const missing = spec.fields.find((field) => field.required && (field.type === "file" ? !file : !values[field.key]?.trim()));
    if (missing) {
        setError(`${missing.label} is required.`);
        return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const transactionDate = values.date ? new Date(`${values.date}T00:00:00`) : null;
    if (transactionDate && transactionDate > today) {
        setError("Transaction date cannot be in the future.");
        return;
    }

    for (const field of spec.fields.filter((item) => item.type === "number")) {
        const rawValue = values[field.key];
        if (!rawValue) continue;
        const number = Number(rawValue);
        if (!Number.isFinite(number) || number < 0 || !Number.isInteger(number * 100)) {
          setError(`${field.label} must be a non-negative amount with no more than 2 decimal places.`);
          return;
        }
        if (field.key !== "expected" && field.key !== "counted" && number === 0) {
          setError(`${field.label} must be greater than zero.`);
          return;
        }
    }

    if (["journal-entry", "reverse-entry", "adjustment-entry"].includes(action) && Number(values.debit) !== Number(values.credit)) {
        setError("Journal entry must balance: total debits must equal total credits.");
        return;
    }
    if (action === "chart-account") {
        const code = Number(values.code);
        if (!Number.isInteger(code) || code < 1000 || code > 6999) {
          setError("Account code must be a whole number between 1000 and 6999.");
          return;
        }
    }
    if (action === "period-close" && values.confirmation?.trim() !== "CLOSE") {
        setError("Type CLOSE exactly to confirm this preview period close.");
        return;
    }
    if (["cash-count", "petty-verify"].includes(action) && Number(values.expected) !== Number(values.counted) && !values.notes?.trim()) {
        setError("Add a note explaining the cash count variance.");
        return;
    }

    onSubmit(values, file);
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
    }}>
        <section className="modal workflow-modal" role="dialog" aria-modal="true" aria-labelledby="workflow-title">
          <div className="modal-heading">
            <div>
              <span className="section-kicker">LOCAL MVP PREVIEW</span>
              <h2 id="workflow-title">{spec.title}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button>
          </div>
          <p className="modal-description">
            {action === "customer-edit" || action === "supplier-edit"
              ? "Changes apply to this browser preview only and are not saved to a server."
              : action === "invoice-payment" || action === "bill-payment"
                ? "Record the payment in this browser preview. It updates the sample balance only; nothing is sent to a server or ledger."
              : "Complete the form to add a sample record in this browser session. It will not be sent to a server or posted to a ledger."}
          </p>
          <form onSubmit={submit}>
            <div className="workflow-fields">
              {spec.fields.map((field) => (
                <label className={`form-field${field.type === "textarea" ? " workflow-field-wide" : ""}`} key={field.key}>
                  <span>{field.label}{field.required && <i aria-hidden="true"> *</i>}</span>
                  {field.type === "select" ? (
                    <select
                      value={values[field.key] ?? ""}
                      onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                      required={field.required}
                    >
                      <option value="" disabled>Select {field.label.toLowerCase()}</option>
                      {field.options?.map((option) => <option key={option}>{option}</option>)}
                    </select>
                  ) : field.type === "textarea" ? (
                    <textarea
                      value={values[field.key] ?? ""}
                      onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                      placeholder={field.placeholder}
                      required={field.required}
                      rows={3}
                    />
                  ) : field.type === "file" ? (
                    <input
                      type="file"
                      accept={field.accept}
                      required={field.required}
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    />
                  ) : (
                    <input
                      type={field.type ?? "text"}
                      min={field.type === "number" ? "0" : undefined}
                      step={field.step}
                      value={values[field.key] ?? ""}
                      onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                      placeholder={field.placeholder}
                      required={field.required}
                    />
                  )}
                </label>
              ))}
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="preview-warning">
              <ShieldCheck size={16} />
              <span>Preview only · attachments and records stay in this browser and are not uploaded.</span>
            </div>
            <div className="modal-actions">
              <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
              <button type="submit" className="button button-primary">
                {action === "customer-edit" || action === "supplier-edit" ? "Save profile"
                  : action === "bill-payment" || action === "invoice-payment" ? "Record payment"
                    : "Save preview record"}
              </button>
            </div>
          </form>
        </section>
    </div>
  );
}

function ModulePage({
  title,
  description,
  data,
  roleTitle,
  workspaceName,
  actions,
  onAction,
  onRowAction,
  onExport,
}: {
  title: string;
  description: string;
  data?: { columns: string[]; rows: string[][] };
  roleTitle: string;
  workspaceName: string;
  actions: { label: string; action: WorkflowAction | ActionKind }[];
  onAction: (action: WorkflowAction | ActionKind) => void;
  onRowAction: (row: string[]) => void;
  onExport: (page: string, format: "csv" | "print", rows?: string[][]) => void;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [actorFilter, setActorFilter] = useState("All users");
  const [sortColumn, setSortColumn] = useState<number | null>(null);
  const [sortAscending, setSortAscending] = useState(true);
  const statusIndex = data?.columns.findIndex((column) =>
    /status|state|decision/i.test(column),
  ) ?? -1;
  const actorIndex = title === "Audit log"
    ? data?.columns.findIndex((column) => /actor|user/i.test(column)) ?? -1
    : -1;
  const actors = actorIndex < 0
    ? []
    : Array.from(new Set(data?.rows.map((row) => row[actorIndex]).filter(Boolean) ?? []));
  const statuses = Array.from(new Set(data?.rows.map((row) => {
    return statusIndex >= 0 ? row[statusIndex] : "";
  }).filter(Boolean) ?? []));
  const filteredRows = (data?.rows.filter((row) => {
    const matchesText = row.join(" ").toLowerCase().includes(query.trim().toLowerCase());
    const matchesStatus = statusFilter === "All statuses" || statusIndex < 0 || row[statusIndex] === statusFilter;
    const matchesActor = actorFilter === "All users" || actorIndex < 0 || row[actorIndex] === actorFilter;
    return matchesText && matchesStatus && matchesActor;
  }) ?? []).sort((left, right) => {
    if (sortColumn === null) return 0;
    const result = left[sortColumn].localeCompare(right[sortColumn], undefined, { numeric: true, sensitivity: "base" });
    return sortAscending ? result : -result;
  });

  function sortBy(index: number) {
    if (sortColumn === index) setSortAscending((ascending) => !ascending);
    else {
      setSortColumn(index);
      setSortAscending(true);
    }
  }

  const rows = data?.rows ?? [];
  const countStatuses = (pattern: RegExp) => rows.filter((row) =>
    statusIndex >= 0 && pattern.test(row[statusIndex]),
  ).length;
  const amountIndex = data?.columns.findIndex((column) => /amount|total|value/i.test(column)) ?? -1;
  const reviewAmount = amountIndex < 0 ? 0 : rows
    .filter((row) => statusIndex >= 0 && /pending|review|awaiting|due/i.test(row[statusIndex]))
    .reduce((total, row) => total + Number(row[amountIndex]?.replace(/[^\d.-]/g, "") || 0), 0);
  const summary = title === "Approval queue"
    ? [
      { label: "Pending decisions", value: String(countStatuses(/pending|review|awaiting/i)), detail: "Require an authorized reviewer" },
      { label: "Value under review", value: money(reviewAmount), detail: "Sample queue value" },
      { label: "Visible requests", value: String(rows.length), detail: "Across this workspace" },
    ]
    : title === "Audit log"
      ? [
          { label: "Events captured", value: String(rows.length), detail: "Visible in this view" },
          { label: "Completed events", value: String(countStatuses(/completed/i)), detail: "Recorded successfully" },
          { label: "Workspace", value: workspaceName, detail: roleTitle },
        ]
      : title === "Subscriptions"
        ? [
            { label: "Active subscriptions", value: String(countStatuses(/active/i)), detail: "In good standing" },
            { label: "Needs attention", value: String(countStatuses(/review|pending|awaiting|due|expired/i)), detail: "Review payment or renewal" },
            { label: "Subscriptions", value: String(rows.length), detail: "Across available branches" },
          ]
        : title === "Cash book"
          ? [
              { label: "Cash entries", value: String(rows.length), detail: `In ${workspaceName}` },
              { label: "Pending review", value: String(countStatuses(/pending|review|awaiting/i)), detail: "Require cashier or reviewer follow-up" },
              { label: "Completed", value: String(countStatuses(/completed|posted|matched/i)), detail: "Recorded in this preview" },
            ]
          : title === "Journal entries"
            ? [
                { label: "Journal entries", value: String(rows.length), detail: `In ${workspaceName}` },
                { label: "Awaiting approval", value: String(countStatuses(/pending|review|awaiting/i)), detail: "Require an authorized reviewer" },
                { label: "Posted", value: String(countStatuses(/posted|completed/i)), detail: "Recorded in this preview" },
              ]
            : ["Firms", "Businesses", "Branches", "Users", "System users", "Customers", "Suppliers", "Chart of accounts", "Subscription plans"].includes(title)
              ? [
                  { label: "Total records", value: String(rows.length), detail: `In ${workspaceName}` },
                  { label: "Active", value: String(countStatuses(/active/i)), detail: "Currently enabled" },
                  { label: "Needs attention", value: String(countStatuses(/review|pending|awaiting|due|expired/i)), detail: "Review recommended" },
                ]
              : statusIndex >= 0
                ? [
                    { label: "Total records", value: String(rows.length), detail: `In ${workspaceName}` },
                    { label: "Open items", value: String(countStatuses(/pending|review|awaiting|due|partially paid|draft|overdue|expired/i)), detail: "Still in progress" },
                    { label: "Completed", value: String(countStatuses(/completed|posted|matched|^paid$|^approved$/i)), detail: "Settled or recorded" },
                  ]
                : [
                    { label: "Total records", value: String(rows.length), detail: `In ${workspaceName}` },
                    { label: "Status tracking", value: "Not available", detail: "This list has no status column" },
                    { label: "Workspace", value: workspaceName, detail: roleTitle },
                  ];

  return (
    <section className={`module-page module-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
      <div className="page-heading module-heading">
        <div>
          <div className="eyebrow"><span className="live-dot" /> {workspaceName.toUpperCase()}</div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="heading-actions">
          <button className="button button-secondary" type="button" onClick={() => onExport(title, "csv", data ? [data.columns, ...filteredRows] : undefined)}>Export CSV <ArrowDownRight size={16} /></button>
          <button className="button button-secondary" type="button" onClick={() => onExport(title, "print", data ? [data.columns, ...filteredRows] : undefined)}>Print <ArrowRight size={16} /></button>
          {actions.map(({ label, action }) => (
            <button key={`${title}-${action}`} className="button button-primary" type="button" onClick={() => onAction(action)}>
              <Plus size={16} /> {label}
            </button>
          ))}
        </div>
      </div>
      <div className="module-summary-grid">
        {summary.map((item, index) => (
          <div className={`module-summary-card summary-tone-${index + 1}`} key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
            <small>{item.detail}</small>
          </div>
        ))}
      </div>
      <article className="card module-table-card">
        <div className="activity-heading">
          <div>
            <span className="section-kicker">{workspaceName.toUpperCase()}</span>
            <h2>{title}</h2>
            <p className="table-result-count">Showing {filteredRows.length} of {rows.length} records</p>
          </div>
          <div className="module-tools">
            <label className="table-search">
              <Search size={15} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${title.toLowerCase()}`} aria-label={`Search ${title}`} />
            </label>
            {statuses.length > 0 && (
              <select aria-label={`Filter ${title} by status`} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option>All statuses</option>
                {statuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            )}
            {actors.length > 0 && (
              <select aria-label="Filter audit log by user" value={actorFilter} onChange={(event) => setActorFilter(event.target.value)}>
                <option>All users</option>
                {actors.map((actor) => <option key={actor}>{actor}</option>)}
              </select>
            )}
          </div>
        </div>
        {data ? (
          <div className="table-scroll">
            <table className="module-table has-row-actions">
              <thead><tr>{data.columns.map((column, index) => (
                <th key={column} scope="col" aria-sort={sortColumn === index ? (sortAscending ? "ascending" : "descending") : "none"}>
                  <button type="button" className="table-sort" onClick={() => sortBy(index)}>{column}<span>{sortColumn === index ? sortAscending ? "↑" : "↓" : "↕"}</span></button>
                </th>
              ))}<th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={`${row[0]}-${row[1]}`}>
                    {row.map((cell, index) => {
                      const column = data.columns[index].toLowerCase();
                      const isStatus = /status|state|decision/i.test(column);
                      return <td key={`${row[0]}-${index}`}>{isStatus ? <StatusBadge status={cell} /> : cell}</td>;
                    })}
                    <td><button type="button" className="row-action" onClick={() => onRowAction(row)}>{rowActionText(title, row, roleTitle)}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredRows.length === 0 && <div className="empty-search"><Search size={19} /><strong>No matching records</strong><span>Adjust your search or status filter.</span></div>}
          </div>
        ) : (
          <div className="module-placeholder"><span className="module-placeholder-icon"><Settings2 size={21} /></span><h3>{title} workspace</h3><p>No sample records are available for this screen yet.</p></div>
        )}
      </article>
      <p className="demo-footnote"><ShieldCheck size={14} /> Sample records only · no changes are sent to the accounting ledger</p>
    </section>
  );
}

function ReportsPage({
  role,
  dataByModule,
  onExport,
}: {
  role: UserRole;
  dataByModule: Record<string, { columns: string[]; rows: string[][] }>;
  onExport: (name: string, format: "csv" | "print", rows?: string[][]) => void;
}) {
  const [selectedReport, setSelectedReport] = useState<(typeof reportCatalog)[number] | null>(null);
  const [period, setPeriod] = useState("This month");
  const [catalogFilter, setCatalogFilter] = useState("All reports");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [scope, setScope] = useState(role === "Product Owner" ? "Platform" : role === "Firm Administrator" ? "Firm" : "Colombo · Main");
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState(() => {
    const today = new Date();
    return toLocalDateInputValue(new Date(today.getFullYear(), today.getMonth(), 1));
  });
  const [toDate, setToDate] = useState(() => toLocalDateInputValue());
  const [sortColumn, setSortColumn] = useState<number | null>(null);
  const [sortAscending, setSortAscending] = useState(true);
  const scopeOptions = role === "Product Owner"
    ? ["Platform", "Serendib Holdings", "Lakeside Group"]
    : role === "Firm Administrator"
      ? ["Serendib Holdings", "Serendib Traders", "Serendib Wholesale"]
      : ["Colombo · Main"];
  const reportCategories = ["All reports", "Financial statements", "Books & transactions", "Customer & supplier"];
  const visibleReports = reportCatalog.filter((report) => {
    const title = report.title.toLowerCase();
    const category = /trial balance|profit|balance sheet|cash flow/.test(title)
      ? "Financial statements"
      : /customer|supplier|receivable|payable/.test(title)
        ? "Customer & supplier"
        : "Books & transactions";
    return (catalogFilter === "All reports" || category === catalogFilter)
      && `${report.title} ${report.desc}`.toLowerCase().includes(catalogSearch.trim().toLowerCase());
  });
  const reportData = selectedReport ? dataByModule[selectedReport.source] : undefined;
  const today = new Date();
  const [rangeStart, rangeEnd] = getReportDateRange(period, today, fromDate, toDate);
  const reportRows = (reportData?.rows.filter((row) => {
    if (!row.join(" ").toLowerCase().includes(query.trim().toLowerCase())) return false;
    if (!reportData) return true;
    const dateIndex = reportData.columns.findIndex((column) => column.toLowerCase().includes("date") || column.toLowerCase() === "issued");
    if (dateIndex < 0) return true;
    const rowDate = parseReportDate(row[dateIndex]);
    if (!rowDate) return false;
    return rowDate >= rangeStart && rowDate < rangeEnd;
  }) ?? []).sort((left, right) => {
    if (sortColumn === null) return 0;
    const comparison = left[sortColumn].localeCompare(right[sortColumn], undefined, { numeric: true, sensitivity: "base" });
    return sortAscending ? comparison : -comparison;
  });
  function sortReportBy(index: number) {
    if (sortColumn === index) setSortAscending((ascending) => !ascending);
    else {
      setSortColumn(index);
      setSortAscending(true);
    }
  }
  const exportRows = selectedReport && reportData
    ? [[selectedReport.title, scope, period, `${toLocalDateInputValue(rangeStart)} to ${toLocalDateInputValue(new Date(rangeEnd.getFullYear(), rangeEnd.getMonth(), rangeEnd.getDate() - 1))}`], reportData.columns, ...reportRows]
    : [];

  return (
    <section className="module-page">
      <div className="page-heading module-heading">
        <div>
          <div className="eyebrow"><span className="live-dot" /> {scope.toUpperCase()}</div>
          <h1>Financial reports</h1>
          <p>Explore the full report catalogue, set a period and scope, and export a sample.</p>
        </div>
        <div className="report-filters">
          <label className="form-field">
            <span>Reporting scope</span>
            <select value={scope} onChange={(event) => setScope(event.target.value)} aria-label="Reporting scope">
              {scopeOptions.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span>Date range</span>
            <select value={period} onChange={(event) => setPeriod(event.target.value)} aria-label="Report date range">
              <option>This month</option>
              <option>Last month</option>
              <option>This quarter</option>
              <option>This year</option>
              <option>Custom dates</option>
            </select>
          </label>
          {period === "Custom dates" && (
            <>
              <label className="form-field"><span>From</span><input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
              <label className="form-field"><span>To</span><input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>
            </>
          )}
        </div>
      </div>
      {period === "Custom dates" && fromDate > toDate && <p className="form-error" role="alert">Start date must be on or before end date.</p>}
      <section className="report-catalog" aria-label="Report catalogue">
        <div className="report-catalog-heading">
          <div>
            <span className="section-kicker">REPORT LIBRARY</span>
            <h2>Choose a report</h2>
            <p>Start with a standard statement or browse activity by book.</p>
          </div>
          <label className="table-search report-catalog-search">
            <Search size={16} />
            <input value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} placeholder="Find a report" aria-label="Search reports" />
          </label>
        </div>
        <div className="report-category-tabs" role="group" aria-label="Filter report categories">
          {reportCategories.map((category) => (
            <button
              type="button"
              key={category}
              className={`report-category-tab${catalogFilter === category ? " active" : ""}`}
              aria-pressed={catalogFilter === category}
              onClick={() => setCatalogFilter(category)}
            >
              {category}
            </button>
          ))}
          <span className="report-catalog-count">{visibleReports.length} reports</span>
        </div>
        <div className="report-grid">
          {visibleReports.map((report) => {
            const Icon = report.icon;
            return (
              <button
                type="button"
                className={`card report-card${selectedReport?.title === report.title ? " selected" : ""}`}
                key={report.title}
                onClick={() => { setSelectedReport(report); setQuery(""); }}
                aria-pressed={selectedReport?.title === report.title}
              >
                <span className="report-icon"><Icon size={19} /></span>
                <div className="report-copy"><span>{scope} · {period}</span><h2>{report.title}</h2><p>{report.desc}</p></div>
                <span className="report-open" aria-hidden="true"><ArrowRight size={17} /></span>
              </button>
            );
          })}
          {visibleReports.length === 0 && (
            <div className="report-empty">
              <Search size={18} />
              <strong>No reports match your search</strong>
              <span>Try a different name or category.</span>
            </div>
          )}
        </div>
      </section>
      {selectedReport && reportData && (
        <article className="card report-detail">
          <div className="activity-heading">
            <div><span className="section-kicker">{scope.toUpperCase()} · {period.toUpperCase()}</span><h2>{selectedReport.title}</h2><p>{selectedReport.desc}</p></div>
            <div className="heading-actions">
              <button className="button button-secondary" type="button" disabled={period === "Custom dates" && fromDate > toDate} onClick={() => onExport(selectedReport.title, "csv", exportRows)}>Download CSV</button>
              <button className="button button-secondary" type="button" disabled={period === "Custom dates" && fromDate > toDate} onClick={() => onExport(selectedReport.title, "print", exportRows)}>Print / PDF</button>
            </div>
          </div>
          <label className="table-search report-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search report rows" aria-label="Search report rows" /></label>
          <div className="table-scroll">
            <table className="module-table">
              <thead><tr>{reportData.columns.map((column, index) => (
                <th key={column} aria-sort={sortColumn === index ? (sortAscending ? "ascending" : "descending") : "none"}>
                  <button type="button" className="table-sort" onClick={() => sortReportBy(index)}>{column}<span>{sortColumn === index ? sortAscending ? "↑" : "↓" : "↕"}</span></button>
                </th>
              ))}</tr></thead>
              <tbody>{reportRows.map((row) => <tr key={row[0]}>{row.map((cell, index) => <td key={`${row[0]}-${index}`}>{cell}</td>)}</tr>)}</tbody>
            </table>
            {reportRows.length === 0 && <div className="empty-search"><Search size={19} /><strong>No matching rows</strong><span>Try a different search term.</span></div>}
          </div>
          <p className="demo-footnote"><ShieldCheck size={14} /> Sample rows only · figures are not calculated from a posted ledger.</p>
        </article>
      )}
      <p className="demo-footnote"><ShieldCheck size={14} /> Branch and consolidated report layouts are previewed here; live totals require the accounting API.</p>
    </section>
  );
}
