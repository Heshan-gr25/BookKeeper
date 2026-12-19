"use client";

import { colomboBusinessDate } from "@/lib/cash-opening";

import {
  Activity,
  ArrowLeftRight,
  AlertTriangle,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Banknote,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  ClipboardList,
  ChevronDown,
  CircleHelp,
  Clock,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileBarChart,
  FileText,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  Menu,
  MoreHorizontal,
  Plus,
  Printer,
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
import { useRouter } from "next/navigation";
import { usePostedBookFlow } from "@/hooks/use-workspace-queries";
import { useDashboardLedger } from "@/hooks/use-dashboard-ledger";
import { useDailyCloseSummary } from "@/hooks/use-daily-close-queries";
import { createWorkspaceTenant, submitBranchPayment, setWorkspaceTenantStatus } from "@/lib/api/workspace";
import { signOutAfterRevocation } from "@/lib/api/auth";
import {
  type ApiRole,
  type AuthTenant,
  type AuthTokensResponse,
  type AuthUser,
  type SubscriptionItem,
  clearStoredTokens,
  fetchCurrentUser,
  getStoredTokens,
  getWorkspaceSubscription,
  listWorkspaceAccounts,
  listWorkspaceAuditLogs,
  listWorkspaceCustomers,
  listWorkspaceInvoices,
  listWorkspaceJournals,
  listWorkspaceTenants,
  listWorkspaceTransactions,
  listWorkspaceUsers,
  loginWithPassword,
  logoutSession,
  refreshAuthTokens,
  requestPasswordReset,
  saveStoredTokens,
} from "@/lib/api/client";
import { getWorkspaceAccessMessage, getWorkspaceAccessState } from "@/lib/subscription-access";
import { getVatRatePercent } from "@/lib/config";
import { AccountMenu } from "./account-menu";
import { ForcePasswordChangeModal } from "./auth/force-password-change-modal";
import { TrendIndicator } from "./ui/trend-indicator";
import { CustomSelect } from "./ui/custom-select";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { FirmUsersPanel } from "./workspace/firm-users-panel";
import { financialValue } from "@/features/workspace/branch-books";
import { RoleDashboardWidgets } from "./dashboard/role-dashboard-widgets";
import { ManagementInsightsWidgets } from "./dashboard/management-widgets";

function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

import { LoginScreen } from "@/features/auth/login-screen";
import {
  type ActionKind,
  type ActivityItem,
  type CashFlowRecord,
  canUseAction,
  buildCashFlowChartData,
  defaultAccounts,
  formatDashboardDate,
  getCashFlowExpenseRecords,
  getPageActions,
  getReportDateRange,
  getRouteForNavLabel,
  initialActivity,
  initialsFromEmail,
  mapApiRoleToUserRole,
  moduleRows,
  money,
  pageDescriptions,
  parseReportDate,
  reportCatalog,
  roleNavigation,
  roleProfiles,
  rowActionText,
  toLocalDateInputValue,
  type UserRole,
  type WorkflowAction,
  workflowSpecs,
} from "@/features/workspace/dashboard-config";
export default function AppDashboard() {
  const router = useRouter();
  const { user: authUser, tenant: authTenant, accessToken } = useWorkspaceSession();
  const [passwordUpdated, setPasswordUpdated] = useState(false);
  const signedIn = authUser !== null;
  const role: UserRole = authUser ? mapApiRoleToUserRole(authUser.role) : "Viewer";
  const [activePage, setActivePage] = useState("Dashboard");
  const [activity, setActivity] = useState(initialActivity);
  const [accounts, setAccounts] = useState(defaultAccounts);
  const [previewModules, setPreviewModules] = useState(moduleRows);
  const [previewCashFlowExpenses, setPreviewCashFlowExpenses] = useState<CashFlowRecord[]>([]);
  const [pettyCashBalance, setPettyCashBalance] = useState(0);
  const [cashOnHand, setCashOnHand] = useState(0);
  const [salesTotal, setSalesTotal] = useState(0);
  const [outstandingTotal, setOutstandingTotal] = useState(0);
  const [invoiceCount, setInvoiceCount] = useState(0);
  const [refreshVersion, refreshWorkspace] = useState(0);
  const [liveTenants, setLiveTenants] = useState<AuthTenant[]>([]);
  const [liveUsers, setLiveUsers] = useState<AuthUser[]>([]);
  const [liveSubscription, setLiveSubscription] = useState<SubscriptionItem | null>(null);
  const [liveSubscriptionError, setLiveSubscriptionError] = useState<unknown>(null);
  const [liveDataError, setLiveDataError] = useState("");
  const [liveLoading, setLiveLoading] = useState(true);
  const [cashFlowTooltip, setCashFlowTooltip] = useState<{
    key: string;
    label: string;
    incomeAmount: string | null;
    expensesAmount: string | null;
  } | null>(null);

  useEffect(() => {
    if (!signedIn || !accessToken) return;
    const requestToken = accessToken;
    let active = true;
    setLiveLoading(true);
    setLiveSubscription(null);
    setLiveSubscriptionError(null);
    setLiveDataError("");

    async function hydrateLiveWorkspace() {
      try {
        const usersRequest = authUser?.permissions?.includes("users:manage")
          ? listWorkspaceUsers(requestToken)
          : Promise.resolve({ users: [] as AuthUser[] });
        const auditRequest = authUser?.permissions?.includes("audit:view") &&
          ["product_owner", "firm_admin", "business_owner", "branch_admin"].includes(authUser.role)
          ? listWorkspaceAuditLogs(requestToken, { limit: 50 })
          : Promise.resolve({ audit_logs: [] });
        const can = (permission: string) => authUser?.permissions?.includes(permission);
        const ledger = can("reports:view") || can("journal:write");
        const sales = ledger || can("sales:write");
        let partial = false;
        function optional<T, F>(request: Promise<T>, fallback: F) {
          return request.catch(() => { partial = true; return fallback; });
        }
        const workspaceRequest = Promise.all([
          ledger ? optional(listWorkspaceAccounts(requestToken), { accounts: [] }) : { accounts: [] },
          ledger || can("journal:approve") ? optional(listWorkspaceJournals(requestToken), { journals: [] }) : { journals: [] },
          sales ? optional(listWorkspaceCustomers(requestToken), { customers: [] }) : { customers: [] },
          sales ? optional(listWorkspaceInvoices(requestToken), { invoices: [] }) : { invoices: [] },
          optional(listWorkspaceTransactions(requestToken), { transactions: [] }),
          optional(listWorkspaceTenants(requestToken), { tenants: [] }),
          optional(usersRequest, { users: [] }),
          optional(auditRequest, { audit_logs: [] }),
        ]);
        const [workspaceResult, subscriptionResult] = await Promise.allSettled([
          workspaceRequest,
          getWorkspaceSubscription(requestToken),
        ]);

        if (!active) return;

        if (subscriptionResult.status === "fulfilled") {
          setLiveSubscription(subscriptionResult.value);
          setLiveSubscriptionError(null);
        } else {
          setLiveSubscriptionError(subscriptionResult.reason);
        }

        if (workspaceResult.status === "rejected") {
          const reason =
            workspaceResult.reason instanceof Error
              ? workspaceResult.reason.message
              : "Unexpected API error.";
          setLiveDataError(`Could not load live workspace data. ${reason}`);
          return;
        }

        setLiveDataError(partial ? "Some workspace data could not be loaded. Totals may be incomplete." : "");
        const [
          accountsRes,
          journalsRes,
          customersRes,
          invoicesRes,
          txRes,
          tenantsRes,
          usersRes,
          auditRes,
        ] = workspaceResult.value;
        const liveAccounts = accountsRes.accounts;
        const liveJournals = journalsRes.journals;
        const liveCustomers = customersRes.customers;
        const liveInvoices = invoicesRes.invoices;
        const liveTx = txRes.transactions;
        const fetchedTenants = tenantsRes.tenants;
        const fetchedUsers = usersRes.users;
        const liveAudit = auditRes.audit_logs;
        const subscription =
          subscriptionResult.status === "fulfilled" ? subscriptionResult.value : null;

        setLiveTenants(fetchedTenants);
        setLiveUsers(fetchedUsers);

        const cashAcc = liveAccounts.find((a) => a.code === "1000" || /cash on hand|cash book/i.test(a.name));
        const pettyAcc = liveAccounts.find((a) => a.code === "1030" || /petty/i.test(a.name));
        setCashOnHand(cashAcc ? Number(cashAcc.opening_balance) || 0 : 0);
        setPettyCashBalance(pettyAcc ? Number(pettyAcc.opening_balance) || 0 : 0);

        const preferredCodes = ["1000", "1010", "1020", "1030"];
        const assetAccounts = liveAccounts.filter((a) => a.type?.toLowerCase() === "asset");
        const preferredAssets = assetAccounts.filter((a) => preferredCodes.includes(a.code));
        const fallbackAssets = assetAccounts.filter((a) => !preferredCodes.includes(a.code));
        const candidateAccounts =
          assetAccounts.length > 0 ? [...preferredAssets, ...fallbackAssets] : liveAccounts;
        const cardAccounts = candidateAccounts
          .slice(0, 4)
          .map((a, idx) => ({
            name: a.name,
            number: a.code,
            balance: Number(a.opening_balance) || 0,
            tone: idx === 0 ? "featured" : "plain",
            icon: a.code === "1030" || /petty|cash/i.test(a.name) ? Wallet : Building2,
          }));
        setAccounts(cardAccounts);

        const activeInvoices = liveInvoices.filter(
          (inv) => inv.status !== "cancelled" && inv.status !== "draft",
        );
        setInvoiceCount(activeInvoices.length);
        setSalesTotal(activeInvoices.reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0));
        setOutstandingTotal(activeInvoices.reduce((sum, inv) => sum + (Number(inv.outstanding) || 0), 0));

        setActivity(
          liveTx.map((tx) => {
            const movement=tx.movement_kind;
            const isInflow=movement==="income" || movement==="receipt";
            const neutral=movement==="transfer" || movement==="journal" || !movement;
            return {
              id: tx.reference || tx.id.slice(0, 8),
              title: tx.description || "Transaction",
              detail: `${tx.book_type.replace(/_/g, " ")} · ${tx.reference || tx.id.slice(0, 8)}`,
              category: tx.book_type.replace(/_/g, " "),
              date: tx.transaction_date,
              amount: Number(tx.amount) || 0,
              direction: neutral ? "neutral" : isInflow ? "in" : "out",
              status: tx.state.replace(/_/g, " "),
              kind: movement==="transfer" ? "Transfer" : movement==="expense" ? "Expense" : neutral ? "Journal" : isInflow ? "Invoice" : "Payment",
            };
          }),
        );

        setPreviewModules((prev) => ({
          ...prev,
          "Chart of accounts": {
            ...prev["Chart of accounts"],
            rows: liveAccounts.map((a) => [
              a.code,
              a.name,
              a.type.charAt(0).toUpperCase() + a.type.slice(1),
              money(Number(a.opening_balance) || 0),
              a.is_active ? "Active" : "Inactive",
            ]),
          },
          "Journal entries": {
            ...prev["Journal entries"],
            rows: liveJournals.map((j) => [
              j.reference || j.id.slice(0, 8),
              j.description,
              j.entry_date,
              j.state.replace(/_/g, " "),
              money(Number(j.amount) || 0),
            ]),
          },
          Customers: {
            ...prev.Customers,
            rows: liveCustomers.map((c) => [
              c.name,
              c.phone || c.email || "—",
              String(c.open_invoices),
              money(Number(c.outstanding) || 0),
              money(Number(c.credit_limit) || 0),
              c.is_active ? "Active" : "Inactive",
            ]),
          },
          Invoices: {
            ...prev.Invoices,
            rows: liveInvoices.map((inv) => [
              inv.invoice_number,
              inv.customer_name,
              inv.invoice_date,
              inv.due_date,
              inv.status,
              money(Number(inv.total_amount) || 0),
              money(Number(inv.paid_amount) || 0),
              money(Number(inv.outstanding) || 0),
            ]),
          },
          "Sales journal": {
            ...prev["Sales journal"],
            rows: liveInvoices.map((inv) => [
              inv.invoice_number,
              inv.customer_name,
              inv.invoice_date,
              inv.status,
              money(Number(inv.total_amount) || 0),
            ]),
          },
          "Cash book": {
            ...prev["Cash book"],
            rows: liveTx
              .filter((t) => t.book_type === "cash")
              .map((t) => [t.transaction_date, t.description, "Cash", t.state.replace(/_/g, " "), money(Number(t.amount) || 0)]),
          },
          "Bank book": {
            ...prev["Bank book"],
            rows: liveTx
              .filter((t) => t.book_type === "bank")
              .map((t) => ["Bank", t.reference || t.id.slice(0, 8), t.transaction_date, t.state.replace(/_/g, " "), money(Number(t.amount) || 0)]),
          },
          Businesses: {
            ...prev.Businesses,
            rows: fetchedTenants
              .filter((t) => t.type === "business")
              .map((t) => [t.name, t.domain || "—", String(fetchedTenants.filter(child => child.parent_id === t.id && child.type === "branch").length), t.status]),
          },
          Branches: {
            ...prev.Branches,
            rows: fetchedTenants
              .filter((t) => t.type === "branch")
              .map((t) => [t.name, fetchedTenants.find(parent => parent.id === t.parent_id)?.name || "—", "—", t.status]),
          },
          Users: {
            ...prev.Users,
            rows: fetchedUsers.map((u) => [u.email, mapApiRoleToUserRole(u.role), authTenant?.name || "—", u.status]),
          },
          ...(subscriptionResult.status === "fulfilled"
            ? {
                Subscriptions: {
                  ...prev.Subscriptions,
                  rows: subscription
                    ? [
                        [
                          authTenant?.name || "Current Firm",
                          subscription.plan,
                          subscription.current_period_end
                            ? subscription.current_period_end.slice(0, 10)
                            : "—",
                          subscription.status,
                          `LKR ${Number(subscription.monthly_price_lkr || 0).toLocaleString()}`,
                        ],
                      ]
                    : [],
                },
              }
            : {}),
          "Audit log": {
            ...prev["Audit log"],
            rows: liveAudit.map((evt) => [
              evt.created_at?.slice(0, 10) ?? "",
              evt.event_type,
              evt.actor_email || "system",
              evt.resource_type,
              evt.status,
            ]),
          },
        }));
      } catch (error) {
        if (active) {
          const reason = error instanceof Error ? error.message : "Unexpected API error.";
          setLiveDataError(`Could not load live workspace data. ${reason}`);
        }
      } finally {
        if (active) setLiveLoading(false);
      }
    }

    void hydrateLiveWorkspace();
    return () => {
      active = false;
    };
  }, [refreshVersion, signedIn, accessToken, authTenant?.name, authUser?.permissions, authUser?.role]);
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
  const [toast, setToastText] = useState("");
  const [toastRevision, setToastRevision] = useState(0);
  const [toastExiting, setToastExiting] = useState(false);
  const [formError, setFormError] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [customer, setCustomer] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [invoiceType, setInvoiceType] = useState("Credit");
  const [quantity, setQuantity] = useState("1");
  const [discount, setDiscount] = useState("0");

  const setToast = (message: string) => {
    setToastText(message);
    setToastExiting(false);
    if (message) setToastRevision((revision) => revision + 1);
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToastExiting(true), 4500);
    return () => window.clearTimeout(timer);
  }, [toast, toastRevision]);

  useEffect(() => {
    if (!toast || !toastExiting) return;
    const timer = window.setTimeout(() => setToastText(""), 220);
    return () => window.clearTimeout(timer);
  }, [toast, toastExiting]);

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
  const isPlatformRole = role === "Product Owner" || role === "Firm Administrator" || role === "Business Owner";
  const isCashier = role === "Cashier";
  const isSalesperson = role === "Salesperson";
  const drawerDate = colomboBusinessDate();
  const canReadBankBalance = authUser?.permissions?.includes("reports:view") ?? false;
  const bankBookBalanceQuery = usePostedBookFlow(!isPlatformRole && canReadBankBalance ? accessToken : null, authTenant?.id ?? authUser?.tenant_id ?? "", "", drawerDate);
  const canReadDrawer = authUser?.permissions?.some((permission) => ["cashbook:write", "reports:view", "journal:write"].includes(permission)) ?? false;
  const cashierSummaryQuery = useDailyCloseSummary(accessToken, authTenant?.id ?? authUser?.tenant_id, drawerDate, !isPlatformRole && canReadDrawer);
  const workspaceAccessState = getWorkspaceAccessState(
    liveSubscription,
    liveSubscriptionError,
    liveLoading
  );
  const workspaceAccessMessage = getWorkspaceAccessMessage(workspaceAccessState);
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
  const ledgerDashboard = useDashboardLedger(accessToken, authTenant?.id ?? authUser?.tenant_id, drawerDate, period, !isPlatformRole && Boolean(authUser?.permissions?.includes("reports:view")));
  const { chartData, chartMax } = ledgerDashboard;
  const ledgerAmount = (value: string) => !ledgerDashboard.available ? "Unavailable" : ledgerDashboard.pending ? "Loading..." : ledgerDashboard.error ? "Unavailable" : financialValue(value);

  const formatAxisTick = (value: number) => {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
    if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
    return String(Math.round(value));
  };
  const invoiceVatRate = getVatRatePercent() ?? 18;
  const invoiceSubtotal = Math.max(Number(amount) * Number(quantity) - Number(discount), 0);
  const invoiceVat = Math.round((invoiceSubtotal * invoiceVatRate / 100 + Number.EPSILON) * 100) / 100;
  const invoiceTotal = Math.round((invoiceSubtotal + invoiceVat + Number.EPSILON) * 100) / 100;

  useEffect(() => {
    if (!signedIn || typeof window === "undefined") return;
    const requestedPage = new URLSearchParams(window.location.search).get("page");
    if (requestedPage && rolePages.includes(requestedPage)) {
      const targetRoute = getRouteForNavLabel(requestedPage);
      if (targetRoute && targetRoute !== "/") {
        router.replace(targetRoute);
        return;
      }
      setActivePage(requestedPage);
    } else {
      setActivePage("Dashboard");
    }
  }, [signedIn, rolePages, router]);

  function showPage(label: string) {
    if (!rolePages.includes(label)) {
      setToast(`${role} preview does not include access to ${label}.`);
      return;
    }
    const targetRoute = getRouteForNavLabel(label);
    if (targetRoute && targetRoute !== "/") {
      router.push(targetRoute);
      setMobileNavOpen(false);
      return;
    }
    setActivePage(label);
    setMobileNavOpen(false);
    router.replace(label === "Dashboard" ? "/" : `/?page=${encodeURIComponent(label)}`);
  }

  function openAction(kind: ActionKind) {
    const allowed = kind === "invoice" || kind === "sale"
      ? role === "Branch Admin" || role === "Salesperson" || role === "Cashier"
      : role === "Branch Admin";
    if (!allowed) {
      setToast(`${role} preview does not have access to that action.`);
      return;
    }
    if (role === "Cashier" && kind === "sale") {
      router.push("/transactions/new?book=cash&mode=receipt");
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
    if (role === "Cashier") {
      const destinations: Partial<Record<WorkflowAction | ActionKind, string>> = {
        sale: "/transactions/new?book=cash&mode=receipt",
        "cash-sale": "/transactions/new?book=cash&mode=receipt",
        "cash-receipt": "/transactions/new?book=cash&mode=receipt",
        "cash-payment": "/transactions/new?book=cash&mode=payment&direction=out",
        "petty-expense": "/transactions/new?book=petty_cash&direction=out",
      };
      const destination = destinations[action];
      if (destination) {
        router.push(destination);
        return;
      }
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
    if (workflowDialog === "business-create" || workflowDialog === "branch-create" || workflowDialog === "subscription-payment") {
      const token = getStoredTokens().accessToken;
      if (!token) throw new Error("Sign in to continue.");
      if (workflowDialog === "subscription-payment") {
        if (!file || file.size > 5 * 1024 * 1024) throw new Error("Choose a receipt up to 5 MB.");
        if (!Number.isInteger(Number(values.months)) || Number(values.months) < 1) throw new Error("Enter whole months.");
        await submitBranchPayment(token, values, file);
        setToast("Payment submitted for verification.");
      } else {
        const created = workflowDialog === "business-create"
          ? await createWorkspaceTenant(token, "business", values.business.trim())
          : await createWorkspaceTenant(token, "branch", values.branch.trim(), values.business);
        setToast(created.name + " created.");
      }
      refreshWorkspace(n => n + 1);
      setWorkflowDialog(null);
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setToast("Choose a file smaller than 5 MB for this preview.");
      return;
    }
    if (workflowDialog === "chart-account" && previewModules["Chart of accounts"].rows.some((row) => row[0] === values.code.trim())) {
      setToast("That account code already exists in this preview.");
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

  async function handleRowAction(row: string[]) {
    const actionLabel = rowActionText(activePage, row, profile.title);
    if (actionLabel === "Deactivate" || actionLabel === "Activate") {
      if (activePage !== "Businesses" && activePage !== "Branches") return;
      const type = activePage === "Branches" ? "branch" : "business";
      const index = previewModules[activePage].rows.indexOf(row);
      const target = liveTenants.filter(t => t.type === type)[index];
      const token = getStoredTokens().accessToken;
      if (!target || target.name !== row[0] || !token) {
        setToast("Refresh the organization list and try again.");
        return;
      }
      if (!window.confirm(actionLabel + " " + target.name + "? This changes access for the organization.")) return;
      try {
        await setWorkspaceTenantStatus(token, target.id, actionLabel === "Activate" ? "active" : "inactive");
        refreshWorkspace(n => n + 1);
        setToast("Organization status updated.");
      } catch (err) {
        setToast(err instanceof Error ? err.message : "Could not update status.");
      }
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
    const enteredCustomerName = customer.trim();
    const matchingCustomer = previewModules.Customers.rows.find(
      (row) => row[0].trim().toLowerCase() === enteredCustomerName.toLowerCase(),
    );
    const invoiceCustomerName = matchingCustomer?.[0] ?? enteredCustomerName;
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

    const isInvoice = dialog === "invoice";
    const isSale = dialog === "sale";
    if (isInvoice && invoiceType === "Credit" && !dueDate) {
      setFormError("Choose an invoice due date.");
      return;
    }
    if (isInvoice && invoiceType === "Credit") {
      const creditLimit = Number(matchingCustomer?.[4]?.replace(/[^\d.-]/g, "") ?? "0");
      const outstanding = Number(matchingCustomer?.[3]?.replace(/[^\d.-]/g, "") ?? "0");
      if (creditLimit > 0 && outstanding + numericAmount > creditLimit) {
        setFormError(`This invoice exceeds the customer’s available credit of ${money(Math.max(creditLimit - outstanding, 0))}.`);
        return;
      }
    }
    const invoiceReference = `INV-${new Date().getFullYear()}-${String(49 + previewModules.Invoices.rows.length - moduleRows.Invoices.rows.length).padStart(3, "0")}`;
    const issueDate = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    if (dialog === "expense") {
      setPreviewCashFlowExpenses((current) => [
        { date: issueDate, amount: money(numericAmount) },
        ...current,
      ]);
    }
    const newItem: ActivityItem = {
      id: isInvoice ? invoiceReference : `DEMO-${Date.now().toString().slice(-5)}`,
      title: isInvoice ? `Invoice created · ${description.trim()}` : description.trim(),
      detail: isInvoice
        ? `${invoiceCustomerName} · ${invoiceType === "Credit" ? `Due ${dueDate}` : "Cash invoice"}`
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
        invoiceCustomerName,
        issueDate,
        invoiceType === "Credit" ? dueDate : "—",
        invoiceStatus,
        money(numericAmount),
        money(paidAmount),
        money(numericAmount - paidAmount),
      ];
      const salesRow = [invoiceReference, invoiceCustomerName, issueDate, invoiceStatus, money(numericAmount)];
      const auditRow = [issueDate, "Invoice created · preview", profile.name, profile.scope, "Completed"];
      setPreviewModules((current) => ({
        ...current,
        Customers: current.Customers.rows.some(
          (row) => row[0].trim().toLowerCase() === invoiceCustomerName.toLowerCase(),
        )
          ? current.Customers
          : {
            ...current.Customers,
            rows: [[invoiceCustomerName, "—", "0", money(0), money(0), "Active"], ...current.Customers.rows],
          },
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

  const pageData = previewModules[activePage];

  return (
    <>
      <div key={activePage} className="page-content page-transition">
          {role !== "Product Owner" && workspaceAccessMessage && (
            <div
              role="status"
              className="mb-4 flex items-start gap-3 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-sm text-[#92400e]"
            >
              <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{workspaceAccessMessage}</p>
            </div>
          )}
          {liveDataError && (
            <div
              role="alert"
              className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm text-[#b91c1c]"
            >
              <span>{liveDataError}</span>
              <button
                type="button"
                className="shrink-0 font-semibold underline underline-offset-2"
                onClick={() => window.location.reload()}
              >
                Refresh
              </button>
            </div>
          )}
          {activePage === "Dashboard" && isPlatformRole ? (
            <ManagementDashboard
              role={role}
              accessToken={accessToken}
              canApprove={Boolean(authUser?.permissions?.includes("journal:approve"))}
              tenant={authTenant}
              tenants={liveTenants}
              users={liveUsers}
              subscription={liveSubscription}
              loading={liveLoading}
              onNavigate={showPage}
            />
          ) : activePage === "Dashboard" ? (
            <>
              <section className="page-heading">
                <div>
                  <div className="eyebrow">
                    <span className="live-dot" /> {formatDashboardDate()}
                    {isViewer && (
                      <span className="ml-2 rounded-full border border-[#d5e6dc] bg-[#e9f6ef] px-2 py-0.5 text-[10px] font-semibold tracking-normal text-[#056b4b]">
                        Read-only access
                      </span>
                    )}
                  </div>
                  <h1>
                    {getTimeOfDayGreeting()},{" "}
                    {(() => {
                      const localPart = authUser?.email?.split("@")[0]?.trim();
                      const firstToken = localPart?.split(/[._-]+/).find(Boolean);
                      return firstToken
                        ? firstToken.charAt(0).toUpperCase() + firstToken.slice(1).toLowerCase()
                        : profile.name.split(" ")[0];
                    })()}{" "}
                    <span className="wave">✦</span>
                  </h1>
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
                    <button className="button button-primary" type="button" onClick={() => router.push("/invoices/new")}>
                      <Plus size={17} /> New invoice
                    </button>
                  )}
                  {role === "Accountant" && (
                    <button className="button button-primary" type="button" onClick={() => showPage("Journal entries")}>
                      <BookOpen size={16} /> Journal queue
                    </button>
                  )}
                  {isCashier && (
                    <button className="button button-primary" type="button" onClick={() => router.push("/transactions/new?mode=receipt")}>
                      <Plus size={17} /> Record receipt
                    </button>
                  )}
                </div>
              </section>

              <section className="metrics-grid" aria-label="Business summary">
                {isCashier ? (
                  <>
                    <MetricCard
                      label="Cash Book"
                      amount={cashierSummaryQuery.isPending ? "Loading…" : cashierSummaryQuery.isError ? "Unavailable" : financialValue(cashierSummaryQuery.data?.expected_cash)}
                      change="Expected cash · today"
                      icon={Wallet}
                      iconTone="mint"
                      onClick={() => showPage("Cash book")}
                    />
                    <MetricCard
                      label="Receipts"
                      amount={cashierSummaryQuery.isPending ? "Loading…" : cashierSummaryQuery.isError ? "Unavailable" : financialValue(cashierSummaryQuery.data?.cash_inflows)}
                      change="Posted cash receipts · today"
                      icon={ArrowDownLeft}
                      iconTone="lavender"
                      onClick={() => showPage("Cash book")}
                    />
                    <MetricCard
                      label="Petty cash"
                      amount={cashierSummaryQuery.isPending ? "Loading…" : cashierSummaryQuery.isError ? "Unavailable" : financialValue(cashierSummaryQuery.data?.petty_cash_balance)}
                      change="Posted petty cash balance"
                      icon={ArrowUpRight}
                      iconTone="peach"
                      onClick={() => router.push("/transactions?book=petty_cash")}
                    />
                    {canReadBankBalance ? <MetricCard
                      label="Bank Book"
                      amount={bankBookBalanceQuery.isPending ? "Loading..." : bankBookBalanceQuery.isError ? "Unavailable" : financialValue(bankBookBalanceQuery.data?.books.find(book => book.book_type === "bank")?.closing_balance)}
                      change={`Posted bank balance - Cash day ${cashierSummaryQuery.data?.current_close?.status === "closed" ? "closed" : cashierSummaryQuery.data?.current_close?.status === "pending_approval" ? "pending review" : "open"}`}
                      icon={Building2}
                      iconTone="rose"
                      onClick={() => router.push("/daily-close")}
                    /> : <MetricCard
                      label="Cash closing"
                      amount={cashierSummaryQuery.isPending ? "Loading…" : cashierSummaryQuery.isError ? "Unavailable" : cashierSummaryQuery.data.current_close?.status === "closed" ? "Closed" : cashierSummaryQuery.data.current_close?.status === "pending_approval" ? "Pending review" : "Open"}
                      change="Today’s cash register"
                      icon={Check}
                      iconTone="rose"
                      onClick={() => router.push("/daily-close")}
                    />}
                  </>
                ) : isSalesperson ? (
                  <>
                    <MetricCard label="Sales total" amount={financialValue(ledgerDashboard.overview.data?.total_billed)} change={`${ledgerDashboard.overview.data?.invoice_count ?? 0} invoices issued`} icon={ShoppingBag} iconTone="mint" comparison={{ currentValue: salesTotal }} onClick={() => router.push("/invoices")} />
                    <MetricCard label="Outstanding invoices" amount={financialValue(ledgerDashboard.overview.data?.outstanding)} change={`${financialValue(ledgerDashboard.overview.data?.pending_cheques)} in pending cheques`} icon={FileText} iconTone="lavender" onClick={() => router.push("/invoices")} />
                    <MetricCard label="Payments received" amount={financialValue(ledgerDashboard.overview.data?.total_paid)} change="Collected from invoices" icon={ArrowDownLeft} iconTone="peach" onClick={() => router.push("/invoices")} />
                    <MetricCard label="Invoices" amount={String(ledgerDashboard.overview.data?.invoice_count ?? 0)} change="Issued invoices" icon={Activity} iconTone="rose" onClick={() => router.push("/invoices")} />
                  </>
                ) : (
                  <>
                      <MetricCard label="Cash drawer" amount={!canReadDrawer ? "Unavailable" : cashierSummaryQuery.isPending ? "Loading..." : cashierSummaryQuery.isError ? "Unavailable" : financialValue(cashierSummaryQuery.data?.expected_cash)} change={cashierSummaryQuery.isPending ? "Loading today's cash balance" : cashierSummaryQuery.isError ? "Open Cash Book to retry" : cashierSummaryQuery.data?.opening_source === "drawer" ? "Today: opening + receipts - payments" : cashierSummaryQuery.data?.opening_source === "closed_snapshot" ? "Saved daily closing balance" : "Accounting opening + posted movements"} icon={Wallet} iconTone="mint" onClick={() => router.push(isViewer ? "/reports" : "/daily-close")} />
                      <MetricCard label="Outstanding invoices" amount={ledgerDashboard.overview.isPending ? "Loading..." : ledgerDashboard.overview.isError ? "Unavailable" : financialValue(ledgerDashboard.overview.data?.outstanding)} change={`${financialValue(ledgerDashboard.overview.data?.pending_cheques)} in pending cheques`} icon={FileText} iconTone="lavender" onClick={() => router.push("/invoices")} />
                      <MetricCard label="Posted income" amount={ledgerAmount(ledgerDashboard.income)} change={period} icon={CreditCard} iconTone="peach" onClick={() => showPage("Reports")} />
                      <MetricCard label="Petty cash" amount={cashierSummaryQuery.isPending ? "Loading..." : cashierSummaryQuery.isError ? "Unavailable" : financialValue(cashierSummaryQuery.data?.petty_cash_balance)} change="Posted balance across all books" icon={Activity} iconTone="rose" onClick={() => router.push(isViewer ? "/reports" : "/transactions?book=petty_cash")} />
                  </>
                )}
              </section>

              {!isViewer && (
                <section className="quick-actions" aria-label="Quick actions">
                  <span className="quick-label">Quick actions</span>
                  {role === "Branch Admin" && (
                    <>
                      <button type="button" className="quick-action" onClick={() => router.push("/transactions/new?book=cash&mode=receipt")}>
                        <span className="quick-icon green"><ArrowDownLeft size={17} /></span>
                        <span>Record a sale</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => router.push("/transactions/new?book=cash&mode=payment&direction=out")}>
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
                      <button type="button" className="quick-action" onClick={() => router.push("/transactions/new")}>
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
                      <button type="button" className="quick-action" onClick={() => router.push("/daily-close#day-opening")}>
                        <span className="quick-icon green"><ArrowDownLeft size={17} /></span>
                        <span>Start day</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => router.push("/transactions/new?book=cash&mode=receipt")}>
                        <span className="quick-icon blue"><ShoppingBag size={17} /></span>
                        <span>Record cash sale</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => router.push("/transactions/new?book=cash")}>
                        <span className="quick-icon green"><ArrowDownLeft size={17} /></span>
                        <span>Record cash receipt</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => router.push("/transactions/new?book=cash&mode=payment&direction=out")}>
                        <span className="quick-icon orange"><ArrowUpRight size={17} /></span>
                        <span>Record cash payment</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => router.push("/transactions/new?book=petty_cash&direction=in")}>
                        <span className="quick-icon violet"><ArrowRightLeft size={17} /></span>
                        <span>Transfer to petty cash</span>
                      </button>
                    </>
                  )}
                  {isSalesperson && (
                    <>
                      <button type="button" className="quick-action" onClick={() => router.push("/invoices/new")}>
                        <span className="quick-icon blue"><FileText size={17} /></span>
                        <span>Create invoice</span>
                      </button>
                      <button type="button" className="quick-action" onClick={() => router.push("/transactions/new?book=sales")}>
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

              {(isCashier || isSalesperson) && (() => {
                const receiptsNum = isCashier
                  ? Number(cashierSummaryQuery.data?.cash_inflows ?? 0)
                  : activity.filter((a) => a.amount > 0).reduce((s, a) => s + a.amount, 0);
                const paymentsNum = isCashier
                  ? Number(cashierSummaryQuery.data?.cash_outflows ?? 0)
                  : activity.filter((a) => a.amount < 0).reduce((s, a) => s + Math.abs(a.amount), 0);
                return (
                  <RoleFocusPanel
                    role={role}
                    onOpen={() => showPage(isCashier ? "Cash book" : "Sales journal")}
                    onPrimary={() => {
                      if (isCashier) router.push("/daily-close");
                      else router.push("/invoices/new");
                    }}
                    cashReceiptsNum={receiptsNum}
                    cashPaymentsNum={paymentsNum}
                    cashReceiptsTotal={isCashier && cashierSummaryQuery.data
                      ? financialValue(cashierSummaryQuery.data?.cash_inflows)
                      : money(receiptsNum)}
                    cashReceiptsCount={isCashier && cashierSummaryQuery.data
                      ? cashierSummaryQuery.data.cash_receipt_count
                      : activity.filter((a) => a.amount > 0).length}
                    cashPaymentsTotal={isCashier && cashierSummaryQuery.data
                      ? financialValue(cashierSummaryQuery.data?.cash_outflows)
                      : money(paymentsNum)}
                    cashPaymentsCount={isCashier && cashierSummaryQuery.data
                      ? cashierSummaryQuery.data.cash_payment_count
                      : activity.filter((a) => a.amount < 0).length}
                    netCashTotal={isCashier && cashierSummaryQuery.data
                      ? financialValue(cashierSummaryQuery.data?.net_cash_movement)
                      : money(receiptsNum - paymentsNum)}
                    salesTotal={financialValue(ledgerDashboard.overview.data?.total_billed)}
                    totalInvoicesCount={activity.filter((a) => a.amount > 0).length}
                  />
                );
              })()}

              {!isCashier && !isSalesperson && <section className="dashboard-grid">
                <article className="card cashflow-card">
                  <div className="card-heading">
                    <div>
                      <span className="section-kicker">CASH FLOW</span>
                      <h2>Income & expenses</h2>
                    </div>
                    <CustomSelect
                      ariaLabel="Select chart period"
                      value={period}
                      options={["This month", "Last 6 months", "This year"]}
                      onChange={(nextPeriod) => {
                        setPeriod(nextPeriod);
                        setCashFlowTooltip(null);
                      }}
                      icon={<CalendarDays size={15} />}
                      align="right"
                      variant="toolbar"
                    />
                  </div>
                  <div className="chart-summary">
                    <div>
                      <span className="summary-label">Income</span>
                      <strong>{ledgerAmount(ledgerDashboard.income)}</strong>
                      <span className="neutral-change"><span>{period}</span></span>
                    </div>
                    <div>
                      <span className="summary-label">Expenses</span>
                      <strong>{ledgerAmount(ledgerDashboard.expenses)}</strong>
                      <span className="neutral-change"><span>Posted income and expenses</span></span>
                    </div>
                    <div>
                      <span className="summary-label">Net</span>
                      <strong className="text-[#056b4b]">{ledgerAmount(ledgerDashboard.net)}</strong>
                      <span className="neutral-change"><span>Income minus expenses</span></span>
                    </div>
                    <div className="chart-legend">
                      <span><i className="legend-income" /> Income</span>
                      <span><i className="legend-expense" /> Expenses</span>
                    </div>
                  </div>
                  {cashFlowTooltip && (
                    <div className="mb-2 flex flex-wrap items-center gap-3 rounded-lg border border-[#dfeee5] bg-[#f5faf7] px-3 py-1.5 text-xs text-[#16261e]">
                      <strong className="font-semibold">{cashFlowTooltip.label}</strong>
                      <span>
                        Income: <strong className="font-mono">{financialValue(cashFlowTooltip.incomeAmount ?? "0.00")}</strong>
                      </span>
                      <span>
                        Expenses: <strong className="font-mono">{financialValue(cashFlowTooltip.expensesAmount ?? "0.00")}</strong>
                      </span>
                    </div>
                  )}
                  <div className="chart" role="img" aria-label={`Income and expenses for ${period.toLowerCase()}`}>
                    <div className="chart-axis">
                      <span>{formatAxisTick(chartMax)}</span>
                      <span>{formatAxisTick(chartMax * 0.75)}</span>
                      <span>{formatAxisTick(chartMax * 0.5)}</span>
                      <span>{formatAxisTick(chartMax * 0.25)}</span>
                      <span>0</span>
                    </div>
                    <div className="chart-plot">
                      <div className="chart-grid-lines"><i /><i /><i /><i /><i /></div>
                      <div className="chart-bars">
                        {chartData.map((month) => (
                          <div
                            className="bar-column cursor-pointer"
                            key={month.label}
                            onMouseEnter={() =>
                              setCashFlowTooltip({
                                key: month.label,
                                label: month.label,
                                incomeAmount: month.incomeAmount,
                                expensesAmount: month.expensesAmount,
                              })
                            }
                            onMouseLeave={() => setCashFlowTooltip(null)}
                          >
                            <div className="bar-pair">
                              <span
                                className="bar income-bar"
                                title={`${month.label} Income: ${financialValue(month.incomeAmount)}`}
                                style={{ height: `${month.income}%` }}
                              />
                              <span
                                className="bar expense-bar"
                                title={`${month.label} Expenses: ${financialValue(month.expensesAmount)}`}
                                style={{ height: `${month.expenses}%` }}
                              />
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
                      <h2>Posted account balances</h2>
                    </div>
                    <button className="icon-button subtle-button" type="button" aria-label="Open chart of accounts" onClick={() => showPage("Chart of accounts")}>
                      <MoreHorizontal size={19} />
                    </button>
                  </div>
                  {liveLoading && accounts.length === 0 ? (
                    <div className="account-list account-skeleton-list" aria-label="Loading accounts">
                      {[0, 1, 2].map((idx) => (
                        <div className="account-skeleton-item" key={idx}>
                          <span className="account-skeleton-icon" />
                          <div className="account-skeleton-copy">
                            <span className="account-skeleton-line wide" />
                            <span className="account-skeleton-line narrow" />
                          </div>
                          <span className="account-skeleton-amount" />
                        </div>
                      ))}
                    </div>
                  ) : accounts.length > 0 ? (
                    <div className="account-list">
                      {accounts.map(({ name, number, tone, icon: Icon }) => (
                        <div className={`account-item ${tone}`} key={`${number}-${name}`}>
                          <div className="account-icon"><Icon size={18} /></div>
                          <div className="account-copy">
                            <strong>{name}</strong>
                            <span>{number}</span>
                          </div>
                          <div className="account-balance">
                            <strong>{!ledgerDashboard.available ? "Unavailable" : ledgerDashboard.accounts.isPending ? "Loading..." : ledgerDashboard.accounts.isError ? "Unavailable" : financialValue(ledgerDashboard.accounts.data?.lines.find((line) => line.code === number)?.balance)}</strong>
                            <span>Posted ledger balance</span>
                          </div>
                          <button className="account-menu" type="button" aria-label={`Open ${name} details`} onClick={() => showPage(name.toLowerCase().includes("petty") ? "Petty cash" : name.toLowerCase().includes("cash") ? "Cash book" : "Bank book")}>
                            <MoreHorizontal size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="accounts-empty">
                      <div className="accounts-empty-icon">
                        <Wallet size={20} />
                      </div>
                      <strong>No accounts yet</strong>
                      <p>Add your cash, bank, or petty cash accounts to track balances here.</p>
                      {canUseAction(role, "chart-account") && (
                        <button
                          className="button button-primary accounts-empty-cta"
                          type="button"
                          onClick={() => startWorkflow("chart-account")}
                        >
                          <Plus size={14} /> Add account
                        </button>
                      )}
                    </div>
                  )}
                  <div className="accounts-footer">
                    <button className="text-link account-link" type="button" onClick={() => showPage("Chart of accounts")}>
                      View all accounts <ArrowRight size={15} />
                    </button>
                    {accounts.length > 0 && (
                      <span className="accounts-count">
                        {accounts.length} {accounts.length === 1 ? "account" : "accounts"}
                      </span>
                    )}
                  </div>
                </article>
              </section>}

              <RoleDashboardWidgets
                role={role}
                accessToken={accessToken}
                tenantId={authTenant?.id ?? authUser?.tenant_id}
                permissions={authUser?.permissions}
                pendingCheques={ledgerDashboard.overview.data?.pending_cheques}
                dailyClose={cashierSummaryQuery.data}
                trialBalance={ledgerDashboard.accounts.data}
              />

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
                    <CustomSelect
                      ariaLabel="Filter activity by status"
                      value={activityStatusFilter}
                      options={["All activity", "Completed", "Needs attention"]}
                      onChange={setActivityStatusFilter}
                      icon={<SlidersHorizontal size={14} />}
                      align="right"
                      variant="toolbar"
                    />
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
          ) : activePage === "Users" && authUser && getStoredTokens().accessToken ? (
            <FirmUsersPanel
              accessToken={getStoredTokens().accessToken ?? ""}
              currentUserId={authUser.id}
              actorRole={authUser.role}
              actorTenant={authTenant}
              onNotify={(msg) => setToast(msg)}
            />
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
                <div className="form-field">
                  <span>Customer</span>
                  <input
                    type="text"
                    list="invoice-customer-options"
                    value={customer}
                    placeholder="Select a customer"
                    aria-label="Customer"
                    onChange={(event) => {
                      setCustomer(event.target.value);
                      setFormError((current) => current === "Enter a customer name." ? "" : current);
                    }}
                  />
                  <datalist id="invoice-customer-options">
                    {previewModules.Customers.rows
                      .filter((row) => row[0].trim())
                      .map((row, index) => <option key={`${row[0]}-${index}`} value={row[0]} />)}
                  </datalist>
                </div>
              )}
              {dialog === "invoice" && (
                <div className="form-row">
                  <div className="form-field">
                    <span>Invoice type</span>
                    <CustomSelect
                      ariaLabel="Invoice type"
                      value={invoiceType}
                      options={["Credit", "Cash"]}
                      onChange={setInvoiceType}
                      variant="form"
                    />
                  </div>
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
                  <div className="form-field">
                    <span>Account</span>
                    <CustomSelect
                      ariaLabel="Account"
                      value="Cash on hand"
                      options={["Cash on hand", "Commercial Bank", "Petty cash"]}
                      onChange={() => {}}
                      variant="form"
                    />
                  </div>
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
          tenants={liveTenants}
          initialValues={workflowInitialValues}
          onClose={() => {
            setWorkflowDialog(null);
            setWorkflowInitialValues({});
            setEditingRecord(null);
            setBillPaymentKey(null);
          }}
          onSubmit={saveWorkflowAction}
        />
      )}

      {authUser?.must_change_password && !passwordUpdated && getStoredTokens().accessToken && (
        <ForcePasswordChangeModal
          accessToken={getStoredTokens().accessToken ?? ""}
          email={authUser.email}
          onCompleted={() => {
            setPasswordUpdated(true);
            setToast("Password updated. Welcome to Book-Keeper.");
          }}
        />
      )}

      {toast && (
        <div className={`toast${toastExiting ? " is-exiting" : ""}`} role="status">
          <Check size={17} />
          <span>{toast}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setToastExiting(true)}><X size={15} /></button>
        </div>
      )}
    </>
  );
}

function RoleFocusPanel({
  role,
  onOpen,
  onPrimary,
  cashReceiptsNum,
  cashPaymentsNum,
  cashReceiptsTotal,
  cashReceiptsCount,
  cashPaymentsTotal,
  cashPaymentsCount,
  netCashTotal,
  salesTotal,
  totalInvoicesCount,
}: {
  role: UserRole;
  onOpen: () => void;
  onPrimary: () => void;
  cashReceiptsNum: number;
  cashPaymentsNum: number;
  cashReceiptsTotal: string;
  cashReceiptsCount: number;
  cashPaymentsTotal: string;
  cashPaymentsCount: number;
  netCashTotal: string;
  salesTotal: string;
  totalInvoicesCount: number;
}) {
  const isCashier = role === "Cashier";
  const totalFlow = cashReceiptsNum + cashPaymentsNum;
  const inflowPct = totalFlow > 0 ? Math.round((cashReceiptsNum / totalFlow) * 100) : 0;

  const highlights = isCashier
    ? [
        {
          label: "Cash inflows",
          value: cashReceiptsTotal,
          status: `${cashReceiptsCount} receipt${cashReceiptsCount === 1 ? "" : "s"}`,
          tone: "emerald" as const,
        },
        {
          label: "Cash outflows",
          value: cashPaymentsTotal,
          status: `${cashPaymentsCount} payment${cashPaymentsCount === 1 ? "" : "s"}`,
          tone: "amber" as const,
        },
        {
          label: "Net cash movement",
          value: netCashTotal,
          status: cashReceiptsNum >= cashPaymentsNum ? "Net positive" : "Net outflow",
          tone: "neutral" as const,
        },
      ]
    : [
        {
          label: "Sales total",
          value: salesTotal,
          status: `${totalInvoicesCount} recorded`,
          tone: "emerald" as const,
        },
        {
          label: "Receipts collected",
          value: cashReceiptsTotal,
          status: `${cashReceiptsCount} payment${cashReceiptsCount === 1 ? "" : "s"}`,
          tone: "neutral" as const,
        },
        {
          label: "Register status",
          value: "Active",
          status: "Ready for billing",
          tone: "amber" as const,
        },
      ];

  return (
    <section className="rounded-2xl border border-[#e4ece7] bg-white p-5 shadow-xs">
      <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#07865e]">
            {isCashier ? "CASH BOOK · TODAY'S SHIFT" : "SALES JOURNAL · OVERVIEW"}
          </span>
          <h2 className="mt-1 text-lg font-bold tracking-[-0.02em] text-[#16261e]">
            {isCashier ? "Your cash at a glance" : "Your customer pipeline"}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#6b7d73]">
            {isCashier
              ? "Track today's drawer inflows, outflows, and net movement before closing your shift."
              : "Keep invoices, sales totals, and customer collections moving from one focused view."}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onPrimary}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-[#07865e] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#056b4b]"
            >
              {isCashier ? "Start Day-End Close" : "New Invoice"}
              <ArrowRight size={14} />
            </button>
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#dce6e0] bg-white px-3.5 text-xs font-semibold text-[#16261e] transition-colors hover:border-[#07865e] hover:text-[#07865e]"
            >
              {isCashier ? "Open cash book" : "Open sales journal"}
            </button>
          </div>
        </div>

        <div className="space-y-3 lg:col-span-8">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {highlights.map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-[#e4ece7] bg-[#f8fbf9] p-4 transition-colors hover:border-[#cde0d5]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6b7d73]">
                    {item.label}
                  </span>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      item.tone === "emerald"
                        ? "bg-[#07865e]"
                        : item.tone === "amber"
                          ? "bg-[#d97706]"
                          : "bg-[#6b7d73]"
                    }`}
                  />
                </div>
                <strong className="mt-2 block text-[17px] font-bold tabular-nums tracking-[-0.02em] text-[#16261e]">
                  {item.value}
                </strong>
                <small className="mt-1 block text-[11px] text-[#829089]">{item.status}</small>
              </div>
            ))}
          </div>

          {isCashier && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#6b7d73]">
                <span>Inflow vs. Outflow ratio</span>
                <span className="font-semibold tabular-nums text-[#16261e]">
                  {totalFlow > 0 ? `${inflowPct}% inflows · ${100 - inflowPct}% outflows` : "No cash movement yet"}
                </span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[#e8efeb]">
                {totalFlow > 0 && (
                  <>
                    <div className="h-full bg-[#07865e] transition-all" style={{ width: `${inflowPct}%` }} />
                    <div className="h-full bg-[#d97706] transition-all" style={{ width: `${100 - inflowPct}%` }} />
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ManagementDashboard({
  role,
  accessToken,
  canApprove,
  tenant,
  tenants,
  users,
  subscription,
  loading,
  onNavigate,
}: {
  role: UserRole;
  accessToken: string | null;
  canApprove: boolean;
  tenant: AuthTenant | null;
  tenants: AuthTenant[];
  users: AuthUser[];
  subscription: SubscriptionItem | null;
  loading: boolean;
  onNavigate: (page: string) => void;
}) {
  const isProductOwner = role === "Product Owner";
  const isBusinessOwner = role === "Business Owner";

  const firms = tenants.filter((t) => t.type === "firm");
  const businesses = tenants.filter((t) => t.type === "business");
  const branches = tenants.filter((t) => t.type === "branch");
  const activeUsers = users.filter((u) => u.status === "active").length;

  const subPeriodEnd = subscription?.current_period_end
    ? new Date(subscription.current_period_end).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : null;

  const summary = isProductOwner
    ? [
        {
          label: "Active firms",
          amount: loading ? "…" : String(firms.filter((f) => f.status === "active").length),
          change: `${firms.length} total registered`,
          icon: Building2,
          iconTone: "mint",
        },
        {
          label: "Active branches",
          amount: loading ? "…" : String(branches.filter((b) => b.status === "active").length),
          change: `${businesses.length} businesses`,
          icon: Wallet,
          iconTone: "lavender",
        },
        {
          label: "Platform users",
          amount: loading ? "…" : String(users.length),
          change: `${activeUsers} active`,
          icon: UsersRound,
          iconTone: "peach",
        },
        {
          label: "System status",
          amount: "Operational",
          change: "Live PostgreSQL telemetry",
          icon: ShieldCheck,
          iconTone: "rose",
        },
      ]
    : [
        {
          label: isBusinessOwner ? "Active branches" : "Businesses",
          amount: loading ? "…" : isBusinessOwner ? String(branches.filter((branch) => branch.status === "active").length) : String(businesses.length),
          change: isBusinessOwner
            ? "Across your workspace"
            : businesses.length === 0
              ? "None created yet"
              : `${businesses.filter((b) => b.status === "active").length} active`,
          icon: Building2,
          iconTone: "mint",
        },
        {
          label: isBusinessOwner ? "Inactive branches" : "Branches",
          amount: loading
            ? "…"
            : isBusinessOwner
              ? String(branches.filter((b) => b.status !== "active").length)
              : String(branches.length),
          change: isBusinessOwner
            ? `${branches.length} total branches`
            : branches.length === 0
              ? "No branches yet"
              : `${branches.filter((b) => b.status === "active").length} active`,
          icon: Wallet,
          iconTone: "lavender",
        },
        {
          label: "Team members",
          amount: loading ? "…" : String(users.length),
          change: `${activeUsers} active`,
          icon: UsersRound,
          iconTone: "peach",
        },
        {
          ...(isBusinessOwner ? {
            label: "Pending invitations",
            amount: loading ? "…" : String(users.filter((user) => user.status === "pending").length),
            change: "Awaiting acceptance",
            icon: UsersRound,
          } : {
          label: "Subscription",
          amount: loading
            ? "…"
            : subscription
              ? subscription.plan.charAt(0).toUpperCase() + subscription.plan.slice(1)
              : "Unassigned",
          change: subscription
            ? subPeriodEnd
              ? `Valid until ${subPeriodEnd}`
              : subscription.status
            : "Awaiting plan assignment",
          icon: CreditCard,
          }),
          iconTone: "rose",
        },
      ];

  const portfolioItems = isProductOwner
    ? firms
    : isBusinessOwner
      ? branches
      : [...businesses, ...branches];

  const eyebrowLabel = isProductOwner
    ? "PLATFORM BACKOFFICE"
    : (tenant?.name || "FIRM WORKSPACE").toUpperCase();

  return (
    <section className="management-dashboard">
      <div className="page-heading management-heading">
        <div>
          <div className="eyebrow">
            <span className="live-dot" /> {eyebrowLabel}
          </div>
          <h1>
            {isProductOwner
              ? "Platform overview"
              : isBusinessOwner
                ? "Business overview"
                : "Firm overview"}
          </h1>
          <p>
            {isProductOwner
              ? "Monitor firms, users and platform health from one secure backoffice."
              : isBusinessOwner
                ? "Manage your branches, staff and daily accounting operations."
                : "See how your businesses, branches and subscriptions are doing."}
          </p>
        </div>
        <div className="heading-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => onNavigate(isProductOwner ? "System users" : "Branches")}
          >
            <UsersRound size={16} /> {isProductOwner ? "Review users" : "View branches"}
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() =>
              onNavigate(isProductOwner ? "Firms" : isBusinessOwner ? "Users" : "Businesses")
            }
          >
            {isBusinessOwner ? <UsersRound size={16} /> : <Plus size={16} />}{" "}
            {isProductOwner
              ? "Create firm"
              : isBusinessOwner
                ? "Manage users"
                : "Create business"}
          </button>
        </div>
      </div>

      <div
        className="metrics-grid management-metrics"
        aria-label={isProductOwner ? "Platform summary" : isBusinessOwner ? "Business summary" : "Firm summary"}
      >
        {summary.map((item) => (
          <MetricCard key={item.label} {...item} />
        ))}
      </div>

      <div className="management-grid">
        <article className="card management-table-card">
          <div className="card-heading">
            <div>
              <span className="section-kicker">
                {isProductOwner ? "TENANT HEALTH" : "ORGANIZATION PORTFOLIO"}
              </span>
              <h2>
                {isProductOwner
                  ? "Registered firms"
                  : isBusinessOwner
                    ? "Branches"
                    : "Businesses & branches"}
              </h2>
            </div>
            <button
              type="button"
              className="text-link"
              onClick={() =>
                onNavigate(isProductOwner ? "Firms" : isBusinessOwner ? "Branches" : "Businesses")
              }
            >
              View all <ArrowRight size={15} />
            </button>
          </div>

          {loading ? (
            <div style={{ padding: "24px 0", color: "var(--muted)", fontSize: 13 }}>
              Loading organization data...
            </div>
          ) : portfolioItems.length === 0 ? (
            <div
              style={{
                padding: "28px 16px",
                textAlign: "center",
                borderRadius: 12,
                border: "1px dashed var(--line)",
                background: "#fafcfb",
              }}
            >
              <strong style={{ display: "block", fontSize: 14, color: "var(--ink)" }}>
                {isBusinessOwner
                  ? "No branches created yet"
                  : "No businesses or branches created yet"}
              </strong>
              <p style={{ margin: "6px 0 14px", fontSize: 12.5, color: "var(--muted)" }}>
                {isBusinessOwner
                  ? "Add your first branch to start recording transactions and assigning staff."
                  : "Create your first business unit to organize branches, staff, and accounts."}
              </p>
              <button
                type="button"
                className="button button-primary"
                onClick={() => onNavigate(isBusinessOwner ? "Branches" : "Businesses")}
              >
                <Plus size={15} /> {isBusinessOwner ? "Create first branch" : "Create first business"}
              </button>
            </div>
          ) : (
            <div className="table-scroll">
              <table className="module-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Type</th>
                    <th>Domain</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {portfolioItems.slice(0, 8).map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.name}</strong></td>
                      <td style={{ textTransform: "capitalize" }}>{item.type}</td>
                      <td><code>{item.domain || "—"}</code></td>
                      <td><StatusBadge status={item.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        {isBusinessOwner ? (
          <article className="card management-watch-card">
            <div className="card-heading">
              <div>
                <span className="section-kicker">OPERATIONS</span>
                <h2>Review business activity</h2>
              </div>
            </div>
            <div className="grid gap-3">
              {["Approval queue", "Reports", "Audit log"].map((page) => (
                <button key={page} type="button" className="button button-secondary justify-between" onClick={() => onNavigate(page)}>
                  {page} <ArrowRight size={15} />
                </button>
              ))}
            </div>
          </article>
        ) : (
        <article className="card management-watch-card">
          <div className="card-heading">
            <div>
              <span className="section-kicker">
                {isProductOwner ? "SYSTEM WATCH" : "SUBSCRIPTION STATUS"}
              </span>
              <h2>{isProductOwner ? "Platform status" : "Billing & plan"}</h2>
            </div>
            <span className="watch-count">{subscription ? "1" : "0"}</span>
          </div>

          <div className="watch-list">
            {subscription ? (
              <>
                <div className="watch-item">
                  <span className="watch-dot" />
                  <span>
                    <strong style={{ textTransform: "capitalize" }}>
                      {subscription.plan} plan · {subscription.status}
                    </strong>
                    <small>
                      LKR {Number(subscription.monthly_price_lkr || 0).toLocaleString()} / mo
                      {subPeriodEnd ? ` · Valid until ${subPeriodEnd}` : ""}
                    </small>
                  </span>
                </div>
                <div className="watch-item">
                  <span className="watch-dot" />
                  <span>
                    <strong>Tenant isolation active</strong>
                    <small>
                      Scoped to {tenant?.name || "current tenant"} ({tenant?.domain || "workspace"})
                    </small>
                  </span>
                </div>
              </>
            ) : (
              <div className="watch-item">
                <span className="watch-dot" />
                <span>
                  <strong>No billing plan assigned yet</strong>
                  <small>
                    Contact the Book-Keeper platform administrator to assign a plan and activate
                    billing.
                  </small>
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            className="button button-secondary management-watch-action"
            onClick={() => onNavigate("Subscriptions")}
          >
            {isProductOwner ? "Review subscriptions" : "Manage subscriptions"}{" "}
            <ArrowRight size={15} />
          </button>
        </article>
        )}
      </div>

      {!isProductOwner && (
        <ManagementInsightsWidgets
          role={role}
          accessToken={accessToken}
          canApprove={canApprove}
          tenants={tenants}
          users={users}
        />
      )}
    </section>
  );
}

function MetricCard({
  label,
  amount,
  change,
  icon: Icon,
  iconTone,
  comparison,
  alert,
  onClick,
}: {
  label: string;
  amount: string;
  change: string;
  icon: LucideIcon;
  iconTone: string;
  comparison?: { currentValue: number | null; previousValue?: number | null };
  alert?: boolean;
  onClick?: () => void;
}) {
  return (
    <article
      className={`metric-card${onClick ? " cursor-pointer transition hover:border-[#07865e]/40 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#07865e]" : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <div className="metric-top">
        <span className={`metric-icon ${iconTone}`} aria-hidden="true"><Icon size={18} strokeWidth={1.9} /></span>
        {onClick && <ArrowRight size={14} className="text-[#95a099]" aria-hidden="true" />}
      </div>
      <span className="metric-label">{label}</span>
      <strong className="metric-amount">{amount}</strong>
      <div className={`metric-change${alert ? " metric-alert" : ""}`}>
        {comparison && <TrendIndicator {...comparison} />}
        {!comparison && alert && <span className="alert-dot" />}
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
                    {item.direction === "neutral" ? <ArrowLeftRight size={16} /> : item.direction === "in" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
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
  tenants,
  action,
  initialValues,
  onClose,
  onSubmit,
}: {
  tenants: AuthTenant[];
  action: WorkflowAction;
  initialValues?: Record<string, string>;
  onClose: () => void;
  onSubmit: (values: Record<string, string>, file: File | null) => Promise<void>;
}) {
  const live = ["business-create", "branch-create", "subscription-payment"].includes(action);
  const [saving, setSaving] = useState(false);
  const spec = workflowSpecs[action];
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(spec.fields.filter((field) => field.type === "date").map((field) => [field.key, toLocalDateInputValue()])),
    ...initialValues,
  }));
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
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

    if (saving) return;
    setSaving(true);
    try { await onSubmit(values, file); }
    catch (e) { setError(e instanceof Error ? e.message : "Save failed."); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
    }}>
        <section className="modal workflow-modal" role="dialog" aria-modal="true" aria-labelledby="workflow-title">
          <div className="modal-heading">
            <div>
              <span className="section-kicker">{live ? "WORKSPACE" : "LOCAL MVP PREVIEW"}</span>
              <h2 id="workflow-title">{spec.title}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button>
          </div>
          <p className="modal-description">
            {live ? "This change will be saved to your workspace." : action === "customer-edit" || action === "supplier-edit"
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
                    <CustomSelect
                      ariaLabel={field.label}
                      value={values[field.key] ?? ""}
                      placeholder={`Select ${field.label.toLowerCase()}`}
                      options={live ? tenants.filter(t => t.type === field.key && t.status === "active")
                        .map(t => ({value:t.id, label:[tenants.find(parent => parent.id === t.parent_id)?.name,t.name].filter(Boolean).join(" / ")})) : field.options ?? []}
                      onChange={(next) => setValues((current) => ({ ...current, [field.key]: next }))}
                      variant="form"
                    />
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
              <span>{live ? "Check the details before saving." : "Preview only · attachments and records stay in this browser and are not uploaded."}</span>
            </div>
            <div className="modal-actions">
              <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
              <button type="submit" disabled={saving} className="button button-primary">
                {saving ? "Saving…" : live ? spec.title : action === "customer-edit" || action === "supplier-edit" ? "Save profile"
                  : action === "bill-payment" || action === "invoice-payment" ? "Record payment"
                    : "Save preview record"}
              </button>
            </div>
          </form>
        </section>
    </div>
  );
}

const moduleSummaryIcons: Partial<Record<string, { icon: LucideIcon; tone: string }>> = {
  "Total records": { icon: FileText, tone: "records" },
  "Open items": { icon: Clock, tone: "pending" },
  "Cash entries": { icon: Banknote, tone: "cash" },
  "Pending review": { icon: Clock, tone: "pending" },
  "Pending decisions": { icon: Clock, tone: "pending" },
  "Awaiting approval": { icon: Clock, tone: "pending" },
  "Value under review": { icon: Banknote, tone: "currency" },
  "Visible requests": { icon: ClipboardList, tone: "records" },
  "Journal entries": { icon: BookOpen, tone: "ledger" },
  "Events captured": { icon: ClipboardList, tone: "records" },
  "Completed events": { icon: Check, tone: "completed" },
  "Active subscriptions": { icon: Check, tone: "completed" },
  "Needs attention": { icon: AlertTriangle, tone: "attention" },
  Subscriptions: { icon: CreditCard, tone: "ledger" },
  Active: { icon: Check, tone: "completed" },
  "Status tracking": { icon: Activity, tone: "records" },
  Workspace: { icon: Building2, tone: "records" },
  Posted: { icon: Check, tone: "completed" },
  Completed: { icon: Check, tone: "completed" },
};

function isNumericModuleColumn(column: string) {
  return /amount|total|balance|value|price|paid|collected|outstanding|debit|credit/i.test(column);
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
  const usesLedgerCardLayout = [
    "Cash book",
    "Sales journal",
    "Journal entries",
    "Approval queue",
    "Chart of accounts",
    "Bank book",
    "Bank reconciliation",
    "Invoices",
  ].includes(title);
  const ledgerHeading = title === "Sales journal" ? "Sales journal entries" : title;

  return (
    <section className={`module-page module-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}${usesLedgerCardLayout ? " module-ledger" : ""}`}>
      <div className="page-heading module-heading">
        <div>
          <div className="eyebrow"><span className="live-dot" /> {workspaceName.toUpperCase()}</div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="heading-actions">
          <button className="button button-secondary" type="button" onClick={() => onExport(title, "csv", data ? [data.columns, ...filteredRows] : undefined)}><Download size={15} /> Export CSV</button>
          <button className="button button-secondary" type="button" onClick={() => onExport(title, "print", data ? [data.columns, ...filteredRows] : undefined)}><Printer size={15} /> Print</button>
          {actions.map(({ label, action }) => (
            <button key={`${title}-${action}`} className="button button-primary" type="button" onClick={() => onAction(action)}>
              <Plus size={16} /> {label}
            </button>
          ))}
        </div>
      </div>
      <div className="module-summary-grid">
        {summary.map((item, index) => {
          const summaryIcon = usesLedgerCardLayout ? moduleSummaryIcons[item.label] : undefined;
          return (
            <div className={`module-summary-card summary-tone-${index + 1}`} key={item.label}>
              {usesLedgerCardLayout ? (
                <div className="module-summary-heading">
                  <span>{item.label}</span>
                  {summaryIcon && (
                    <span className={`module-summary-icon module-summary-icon--${summaryIcon.tone}`} aria-hidden="true">
                      <summaryIcon.icon size={14} strokeWidth={1.8} />
                    </span>
                  )}
                </div>
              ) : (
                <span>{item.label}</span>
              )}
              <strong>{item.value}</strong>
              <small>{item.detail}</small>
            </div>
          );
        })}
      </div>
      <article className="card module-table-card">
        <div className="activity-heading">
          <div>
            {!usesLedgerCardLayout && <span className="section-kicker">{workspaceName.toUpperCase()}</span>}
            <h2>{ledgerHeading}</h2>
            <p className="table-result-count">Showing {filteredRows.length} of {rows.length} records</p>
          </div>
          <div className="module-tools">
            <label className="table-search">
              <Search size={15} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${title.toLowerCase()}`} aria-label={`Search ${title}`} />
            </label>
            {(statuses.length > 0 || usesLedgerCardLayout) && statusIndex >= 0 && (
              <CustomSelect
                ariaLabel={`Filter ${title} by status`}
                value={statusFilter}
                options={["All statuses", ...statuses]}
                onChange={setStatusFilter}
                icon={<SlidersHorizontal size={13} />}
                align="right"
                variant="toolbar"
                className="module-status-select"
              />
            )}
            {actors.length > 0 && (
              <CustomSelect
                ariaLabel="Filter audit log by user"
                value={actorFilter}
                options={["All users", ...actors]}
                onChange={setActorFilter}
                align="right"
                variant="toolbar"
              />
            )}
          </div>
        </div>
        {data ? (
          <div className="table-scroll">
            <table className="module-table has-row-actions">
              <thead>
                <tr>
                  {data.columns.map((column, index) => (
                    <th
                      key={column}
                      className={usesLedgerCardLayout && isNumericModuleColumn(column) ? "module-numeric-heading" : undefined}
                      scope="col"
                      aria-sort={sortColumn === index ? (sortAscending ? "ascending" : "descending") : "none"}
                    >
                      <button type="button" className="table-sort" onClick={() => sortBy(index)}>
                        {column}
                        <span>{sortColumn === index ? sortAscending ? "↑" : "↓" : "↕"}</span>
                      </button>
                    </th>
                  ))}
                  <th className="module-actions-heading" scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={`${row[0]}-${row[1]}`}>
                    {row.map((cell, index) => {
                      const column = data.columns[index].toLowerCase();
                      const isStatus = /status|state|decision/i.test(column);
                      const isNumeric = isNumericModuleColumn(column);
                      const cellClassName = [
                        isStatus && "module-status-cell",
                        usesLedgerCardLayout && isNumeric && "module-numeric-cell",
                      ].filter(Boolean).join(" ");
                      return (
                        <td className={cellClassName || undefined} key={`${row[0]}-${index}`}>
                          {isStatus ? <StatusBadge status={cell} /> : <span className="module-cell-text" title={cell}>{cell}</span>}
                        </td>
                      );
                    })}
                    <td className={usesLedgerCardLayout ? "module-row-actions-cell" : undefined}><button type="button" className="row-action" onClick={() => onRowAction(row)}>{rowActionText(title, row, roleTitle)}</button></td>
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
          <div className="form-field">
            <span>Reporting scope</span>
            <CustomSelect
              ariaLabel="Reporting scope"
              value={scope}
              options={scopeOptions}
              onChange={setScope}
              variant="form"
            />
          </div>
          <div className="form-field">
            <span>Date range</span>
            <CustomSelect
              ariaLabel="Report date range"
              value={period}
              options={["This month", "Last month", "This quarter", "This year", "Custom dates"]}
              onChange={setPeriod}
              align="right"
              variant="form"
            />
          </div>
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
              <button className="button button-secondary" type="button" disabled={period === "Custom dates" && fromDate > toDate} onClick={() => onExport(selectedReport.title, "csv", exportRows)}><Download size={15} /> Download CSV</button>
              <button className="button button-secondary" type="button" disabled={period === "Custom dates" && fromDate > toDate} onClick={() => onExport(selectedReport.title, "print", exportRows)}><Printer size={15} /> Print / PDF</button>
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
              <tbody>{reportRows.map((row) => <tr key={row[0]}>{row.map((cell, index) => <td key={`${row[0]}-${index}`}><span className="module-cell-text" title={cell}>{cell}</span></td>)}</tr>)}</tbody>
            </table>
            {reportRows.length === 0 && <div className="empty-search"><Search size={19} /><strong>No matching rows</strong><span>Try a different search term.</span></div>}
          </div>
          <p className="demo-footnote"><ShieldCheck size={14} /> Preview figures · final totals are calculated from posted ledger entries.</p>
        </article>
      )}
      <p className="demo-footnote"><ShieldCheck size={14} /> Branch and consolidated report layouts reflect posted ledger activity.</p>
    </section>
  );
}
