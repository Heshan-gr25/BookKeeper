import { ApiError, apiFetch, apiFetchBlob, buildPageQuery } from "./http";
import { savePDF, pdfFilename, preparePDFDownload } from "../pdf-downloads";
import type {
  ApprovalRequestItem,
  AuditLogItem,
  AuthTenant,
  AuthUser,
  JournalWorkflowResult,
  PageMeta,
  PageQuery,
  SubmitWorkspaceApprovalInput,
  SubscriptionItem,
  WorkspaceAccountItem,
  WorkspaceCustomerItem,
  WorkspaceInvoiceItem,
  WorkspaceJournalItem,
  WorkspaceTransactionItem,
} from "./types";

export function listWorkspaceAuditLogs(
  accessToken: string,
  params?: { event_type?: string; resource_type?: string; limit?: number; offset?: number }
): Promise<{ audit_logs: AuditLogItem[] }> {
  const query = new URLSearchParams();
  if (params?.event_type) query.set("event_type", params.event_type);
  if (params?.resource_type) query.set("resource_type", params.resource_type);
  if (params?.limit !== undefined) query.set("limit", String(params.limit));
  if (params?.offset !== undefined) query.set("offset", String(params.offset));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiFetch<{ audit_logs: AuditLogItem[] }>(`/api/v1/audit-logs${suffix}`, {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

export async function getWorkspaceSubscription(
  accessToken: string, branchId?: string
): Promise<SubscriptionItem | null> {
  try {
    return await apiFetch<SubscriptionItem>("/api/v1/subscriptions/current" + (branchId ? "?tenant_id=" + encodeURIComponent(branchId) : ""), {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function listWorkspaceAccounts(
  accessToken: string,
  params?: PageQuery
): Promise<{ accounts: WorkspaceAccountItem[]; pagination?: PageMeta }> {
  return apiFetch<{ accounts: WorkspaceAccountItem[]; pagination?: PageMeta }>(
    `/api/v1/accounts${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceJournals(
  accessToken: string,
  params?: PageQuery
): Promise<{ journals: WorkspaceJournalItem[]; pagination?: PageMeta }> {
  return apiFetch<{ journals: WorkspaceJournalItem[]; pagination?: PageMeta }>(
    `/api/v1/journals${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceCustomers(
  accessToken: string,
  params?: PageQuery
): Promise<{ customers: WorkspaceCustomerItem[]; pagination?: PageMeta }> {
  return apiFetch<{ customers: WorkspaceCustomerItem[]; pagination?: PageMeta }>(
    `/api/v1/customers${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceInvoices(
  accessToken: string,
  params?: PageQuery
): Promise<{ invoices: WorkspaceInvoiceItem[]; pagination?: PageMeta }> {
  return apiFetch<{ invoices: WorkspaceInvoiceItem[]; pagination?: PageMeta }>(
    `/api/v1/invoices${buildPageQuery(params)}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

export function listWorkspaceTransactions(
  accessToken: string,
  params?: PageQuery & { book?: CreateTransactionPayload["book_type"] }
): Promise<{ transactions: WorkspaceTransactionItem[]; pagination?: PageMeta }> {
  const query = new URLSearchParams(buildPageQuery(params));
  if (params?.book) query.set("book", params.book);
  return apiFetch<{ transactions: WorkspaceTransactionItem[]; pagination?: PageMeta }>(
    `/api/v1/transactions${query.size ? "?" + query : ""}`,
    {
      accessToken,
      authScope: "workspace",
      cache: "no-store",
    }
  );
}

function branchQuery(id?: string) { return id ? "?branch_id=" + encodeURIComponent(id) : ""; }

export function listWorkspaceApprovals(
  accessToken: string, branchId?: string
): Promise<{ approvals: ApprovalRequestItem[] }> {
  return apiFetch<{ approvals: ApprovalRequestItem[] }>("/api/v1/approvals" + branchQuery(branchId), {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

function postWorkspaceMutation<TResponse>(
  accessToken: string,
  path: string,
  payload?: unknown
): Promise<TResponse> {
  return apiFetch<TResponse>(path, {
    method: "POST",
    accessToken,
    authScope: "workspace",
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}

export function submitWorkspaceApproval(
  accessToken: string,
  payload: SubmitWorkspaceApprovalInput
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(accessToken, "/api/v1/approvals", payload);
}

export function approveWorkspaceApproval(
  accessToken: string,
  approvalId: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/approve` + branchQuery(branchId)
  );
}

export function rejectWorkspaceApproval(
  accessToken: string,
  approvalId: string,
  reason: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/reject` + branchQuery(branchId),
    { reason }
  );
}

export function postWorkspaceApproval(
  accessToken: string,
  approvalId: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/post` + branchQuery(branchId)
  );
}

export function cancelWorkspaceApproval(
  accessToken: string,
  approvalId: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/cancel` + branchQuery(branchId)
  );
}

export function resubmitWorkspaceApproval(
  accessToken: string,
  approvalId: string, branchId?: string
): Promise<ApprovalRequestItem> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/resubmit` + branchQuery(branchId)
  );
}

export function submitWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/submit`
  );
}

export function approveWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/approve`
  );
}

export function postWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/post`
  );
}

export function cancelWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/cancel`
  );
}

export function rejectWorkspaceJournal(
  accessToken: string,
  journalId: string,
  reason: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/reject`,
    { reason }
  );
}

export function reverseWorkspaceJournal(
  accessToken: string,
  journalId: string
): Promise<JournalWorkflowResult> {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/journals/${encodeURIComponent(journalId)}/reverse`
  );
}

export type WorkspaceBookItem = {
  id: string;
  book_type: "cash" | "sales" | "petty_cash" | "bank";
  name: string;
  is_active: boolean;
};

export function listWorkspaceBooks(
  accessToken: string
): Promise<{ books: WorkspaceBookItem[] }> {
  return apiFetch<{ books: WorkspaceBookItem[] }>("/api/v1/books", {
    authScope: "workspace",
    accessToken,
  });
}

export type CreateAccountPayload = {
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "income" | "expense" | "cogs";
  opening_balance?: string;
};

export function createWorkspaceAccount(
  accessToken: string,
  payload: CreateAccountPayload
) {
  return postWorkspaceMutation(accessToken, "/api/v1/accounts", payload);
}

export function updateWorkspaceAccount(
  accessToken: string,
  accountId: string,
  payload: { name?: string; is_active?: boolean }
) {
  return apiFetch(`/api/v1/accounts/${encodeURIComponent(accountId)}`, {
    method: "PATCH",
    authScope: "workspace",
    accessToken,
    body: JSON.stringify(payload),
  });
}

export type CreateJournalPayload = {
  book_id: string;
  entry_date: string;
  reference: string;
  description: string;
  line_items: {
    account_id: string;
    amount: string;
    debit_credit: "debit" | "credit";
    description?: string;
  }[];
};

export function createWorkspaceJournal(
  accessToken: string,
  payload: CreateJournalPayload
) {
  return postWorkspaceMutation(accessToken, "/api/v1/journals", payload);
}

export type CreateTransactionPayload = {
  request_id?: string;
  book_type: "cash" | "sales" | "petty_cash" | "bank";
  transaction_date: string;
  reference: string;
  description: string;
  debit_account_id: string;
  credit_account_id: string;
  amount: string;
};

export function createWorkspaceTransaction(
  accessToken: string,
  payload: CreateTransactionPayload
) {
  return postWorkspaceMutation(accessToken, "/api/v1/transactions", payload);
}

export type CreateCustomerPayload = {
  code: string;
  name: string;
  email?: string;
  phone?: string;
  credit_limit?: string;
};

export function createWorkspaceCustomer(
  accessToken: string,
  payload: CreateCustomerPayload
) {
  return postWorkspaceMutation(accessToken, "/api/v1/customers", payload);
}

export function updateWorkspaceCustomer(
  accessToken: string,
  customerId: string,
  payload: { name?: string; email?: string; phone?: string; credit_limit?: string; is_active?: boolean }
) {
  return apiFetch(`/api/v1/customers/${encodeURIComponent(customerId)}`, {
    method: "PATCH",
    authScope: "workspace",
    accessToken,
    body: JSON.stringify(payload),
  });
}

export type InvoiceDiscountType = "percent" | "amount";

export type InvoicePaymentMethod = "cash" | "card" | "bank_transfer";

export type CreateInvoicePayload = {
  invoice_type?: "cash" | "credit";
  customer_id: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  discount_type?: InvoiceDiscountType;
  discount_percent?: string;
  discount_amount?: string;
  pay_now?: boolean;
  payment_method?: InvoicePaymentMethod;
  payment_reference?: string;
  lines: {
    description: string;
    quantity: string;
    unit_price: string;
    tax_rate?: string;
    discount_type?: InvoiceDiscountType;
    discount_percent?: string;
    discount_amount?: string;
  }[];
};

export function createWorkspaceInvoice(
  accessToken: string,
  payload: CreateInvoicePayload
) {
  return postWorkspaceMutation<WorkspaceInvoiceItem>(accessToken, "/api/v1/invoices", payload);
}

export function sendWorkspaceInvoice(accessToken: string, invoiceId: string) {
  return postWorkspaceMutation<WorkspaceInvoiceItem>(accessToken, `/api/v1/invoices/${encodeURIComponent(invoiceId)}/send`);
}

export function cancelWorkspaceInvoice(accessToken: string, invoiceId: string) {
  return postWorkspaceMutation(accessToken, `/api/v1/invoices/${encodeURIComponent(invoiceId)}/cancel`);
}

export type InvoiceCollectionTender = {
  payment_method: "cash" | "bank_transfer" | "card";
  amount: string;
  reference: string;
};

export type InvoiceCollectionPayload = {
  request_id?: string;
  amount: string;
  payment_date: string;
  payment_method?: "cash" | "bank_transfer" | "card";
  reference: string;
  notes: string;
  tenders?: InvoiceCollectionTender[];
};

export interface InvoiceCollectionResult {
  invoice_id: string;
  payment_request_id: string;
  journal_entry_id: string;
  journal_state: string;
  amount: string;
}

export interface InvoiceCollectionItem {
  id: string;
  journal_entry_id: string;
  payment_date: string;
  amount: string;
  payment_method: string;
  reference: string;
  notes: string;
  status: string;
  journal_state: string;
  tenders?: { payment_method: string; amount: string; reference: string }[];
}

export function listInvoiceCollections(token: string, invoiceId: string, params?: PageQuery) {
  return apiFetch<{ payments: InvoiceCollectionItem[]; meta: PageMeta }>(`/api/v1/invoices/${encodeURIComponent(invoiceId)}/payments${buildPageQuery(params)}`, { accessToken: token, authScope: "workspace" });
}

export function recordWorkspaceInvoicePayment(
  accessToken: string,
  invoiceId: string,
  payload: { amount: string; payment_date: string; payment_method?: string; reference?: string; notes?: string; request_id?: string }
) {
  return postWorkspaceMutation<InvoiceCollectionResult>(
    accessToken,
    `/api/v1/invoices/${encodeURIComponent(invoiceId)}/payments`,
    payload
  );
}

export function getWorkspaceInvoicePDF(accessToken: string, invoiceId: string) {
 return apiFetchBlob(`/api/v1/invoices/${encodeURIComponent(invoiceId)}/pdf`, {accessToken,authScope:"workspace",cache:"no-store"});
}
export function getWorkspaceVoucher(accessToken: string, journalID: string) {
 return apiFetchBlob(`/api/v1/journals/${encodeURIComponent(journalID)}/voucher.pdf`, {accessToken,authScope:"workspace",cache:"no-store"});
}
export async function downloadWorkspaceInvoicePDF(accessToken: string, invoiceId: string, invoiceNumber: string) {
 const destination=await preparePDFDownload();
 return savePDF(await getWorkspaceInvoicePDF(accessToken,invoiceId),pdfFilename("invoice",invoiceNumber,invoiceId),destination);
}

export type ReportAccountLine = {
  account_id: string;
  code: string;
  name: string;
  type: string;
  debit_total: string;
  credit_total: string;
  balance: string;
};

export type TrialBalanceReport = {
  as_of: string;
  lines: ReportAccountLine[];
  total_debits: string;
  total_credits: string;
  balanced: boolean;
};

export type ProfitAndLossReport = {
  from: string;
  to: string;
  income: ReportAccountLine[];
  cogs: ReportAccountLine[];
  expenses: ReportAccountLine[];
  total_income: string;
  total_cogs: string;
  gross_profit: string;
  total_expenses: string;
  net_profit: string;
};

export type BalanceSheetReport = {
  as_of: string;
  assets: ReportAccountLine[];
  liabilities: ReportAccountLine[];
  equity: ReportAccountLine[];
  retained_earnings: string;
  total_assets: string;
  total_liabilities: string;
  total_equity: string;
  balanced: boolean;
};

export type CashFlowReport = {
  from: string;
  to: string;
  books: {
    book_type: string;
    book_name: string;
    opening_balance?: string;
    closing_balance?: string;
    inflows: string;
    outflows: string;
    net_flow: string;
  }[];
  total_inflows: string;
  total_outflows: string;
  net_cash_flow: string;
};

export function getTrialBalanceReport(accessToken: string, asOf?: string) {
  const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : "";
  return apiFetch<TrialBalanceReport>(`/api/v1/reports/trial-balance${qs}`, {
    authScope: "workspace",
    accessToken,
  });
}

export function getProfitAndLossReport(accessToken: string, from?: string, to?: string) {
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiFetch<ProfitAndLossReport>(`/api/v1/reports/profit-and-loss${qs}`, {
    authScope: "workspace",
    accessToken,
  });
}

export function getBalanceSheetReport(accessToken: string, asOf?: string) {
  const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : "";
  return apiFetch<BalanceSheetReport>(`/api/v1/reports/balance-sheet${qs}`, {
    authScope: "workspace",
    accessToken,
  });
}

export function getCashFlowReport(accessToken: string, from?: string, to?: string) {
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiFetch<CashFlowReport>(`/api/v1/reports/cash-flow${qs}`, {
    authScope: "workspace",
    accessToken,
  });
}

export type JournalDetailResponse = {
  id: string;
  reference: string;
  description: string;
  entry_date: string;
  state: string;
  total_debits: string;
  total_credits: string;
  line_items: {
    id: string;
    account_id: string;
    amount: string;
    debit_credit: "debit" | "credit";
    description?: string;
  }[];
};

export function getWorkspaceJournalById(
  accessToken: string,
  journalId: string,
  branchId?: string
): Promise<JournalDetailResponse> {
  return apiFetch<JournalDetailResponse>(
    `/api/v1/journals/${encodeURIComponent(journalId)}` + branchQuery(branchId),
    {
      authScope: "workspace",
      accessToken,
    }
  );
}

export type BranchWorkflowSettings = {
  keep_manual_journal_drafts?: boolean;
  keep_transaction_drafts?: boolean;
  require_journal_approval: boolean;
  allow_branch_admin_self_approval: boolean;
};

export type BranchRoleCapabilityRow = {
  role: string;
  permissions: Record<string, boolean>;
};

export type BranchCapabilitiesMatrix = {
  roles: BranchRoleCapabilityRow[];
  workflow_settings: BranchWorkflowSettings;
};

export function getBranchCapabilities(
  accessToken: string,
  branchId?: string
): Promise<BranchCapabilitiesMatrix> {
  return apiFetch<BranchCapabilitiesMatrix>(
    "/api/v1/branch/capabilities" + branchQuery(branchId),
    {
      authScope: "workspace",
      accessToken,
    }
  );
}

export function saveBranchCapabilities(
  accessToken: string,
  payload: BranchCapabilitiesMatrix,
  branchId?: string
): Promise<BranchCapabilitiesMatrix> {
  return apiFetch<BranchCapabilitiesMatrix>(
    "/api/v1/branch/capabilities" + branchQuery(branchId),
    {
      method: "PUT",
      authScope: "workspace",
      accessToken,
      body: JSON.stringify(payload),
    }
  );
}

export function resetBranchCapabilities(
  accessToken: string,
  branchId?: string
): Promise<BranchCapabilitiesMatrix> {
  return apiFetch<BranchCapabilitiesMatrix>(
    "/api/v1/branch/capabilities" + branchQuery(branchId),
    {
      method: "DELETE",
      authScope: "workspace",
      accessToken,
    }
  );
}

export type WorkspaceSupplierItem = {
  id: string;
  code: string;
  name: string;
  email: string;
  phone: string;
  open_bills: number;
  outstanding: string;
  is_active: boolean;
};

export type WorkspaceBillItem = {
 journal_state?:string;
 pending_amount?:string;
 available_to_pay?:string;
 supplier_id: string;
  id: string;
  bill_number: string;
  supplier_name: string;
  bill_date: string;
  due_date: string;
  description: string;
  status: string;
  total_amount: string;
  paid_amount: string;
  outstanding: string;
};

export function listWorkspaceSuppliers(accessToken: string, query?: PageQuery) {
  return apiFetch<{ suppliers: WorkspaceSupplierItem[]; pagination: PageMeta }>(
    `/api/v1/suppliers${buildPageQuery(query)}`,
    { authScope: "workspace", accessToken }
  );
}

export function createWorkspaceSupplier(
  accessToken: string,
  payload: { code: string; name: string; email?: string; phone?: string }
) {
  return postWorkspaceMutation(accessToken, "/api/v1/suppliers", payload);
}

export function updateWorkspaceSupplier(
  accessToken: string,
  supplierId: string,
  payload: { is_active?: boolean; name?: string }
) {
  return apiFetch(`/api/v1/suppliers/${encodeURIComponent(supplierId)}`, {
    method: "PATCH",
    authScope: "workspace",
    accessToken,
    body: JSON.stringify(payload),
  });
}

export function listWorkspaceBills(accessToken: string, query?: PageQuery) {
  return apiFetch<{ bills: WorkspaceBillItem[]; pagination: PageMeta }>(
    `/api/v1/bills${buildPageQuery(query)}`,
    { authScope: "workspace", accessToken }
  );
}

export function createWorkspaceBill(
  accessToken: string,
  payload: {
    supplier_id: string;
    bill_number: string;
    bill_date: string;
    due_date: string;
    description?: string;
    total_amount: string;
  }
) {
  return postWorkspaceMutation(accessToken, "/api/v1/bills", payload);
}

export function recordWorkspaceBillPayment(
  accessToken: string,
  billId: string,
  amount: string,
  requestId?: string
) {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/bills/${encodeURIComponent(billId)}/payments`,
    { amount, request_id: requestId }
  );
}

export type GovernancePolicy = {
  tenant_id: string;
  effective_source: "branch" | "business" | "firm" | "default";
  approval_threshold_lkr: string;
  require_cheque_approval: boolean;
  require_outgoing_approval: boolean;
  outgoing_threshold_lkr: string;
  business_can_approve_limit_changes: boolean;
  period_lock_date: string;
  petty_cash_voucher_cap_lkr: string;
  max_discount_percent: string;
  enforce_credit_limit: boolean;
  cash_variance_tolerance_lkr: string;
};

export type PolicyChangeRequestItem = {
  id: string;
  branch_tenant_id: string;
  branch_name: string;
  requested_by: string;
  state: "pending_business" | "escalated_to_firm" | "approved" | "rejected";
  proposed_threshold_lkr: string;
  proposed_outgoing_threshold_lkr: string;
  proposed_require_cheque_approval: boolean;
  proposed_require_outgoing_approval: boolean;
  reason: string;
  review_note: string;
  created_at: string;
};

export function getGovernancePolicy(accessToken: string): Promise<GovernancePolicy> {
  return apiFetch<GovernancePolicy>("/api/v1/governance/policy", {
    authScope: "workspace",
    accessToken,
  });
}

export function upsertGovernancePolicy(
  accessToken: string,
  payload: GovernancePolicy
): Promise<GovernancePolicy> {
  return apiFetch<GovernancePolicy>("/api/v1/governance/policy", {
    method: "PUT",
    authScope: "workspace",
    accessToken,
    body: JSON.stringify(payload),
  });
}

export function listPolicyChangeRequests(
  accessToken: string
): Promise<{ requests: PolicyChangeRequestItem[] }> {
  return apiFetch<{ requests: PolicyChangeRequestItem[] }>("/api/v1/governance/policy-requests", {
    authScope: "workspace",
    accessToken,
  });
}

export function createPolicyChangeRequest(
  accessToken: string,
  payload: {
    proposed_threshold_lkr: string;
    proposed_outgoing_threshold_lkr: string;
    proposed_require_cheque_approval: boolean;
    proposed_require_outgoing_approval: boolean;
    reason: string;
  }
) {
  return postWorkspaceMutation(accessToken, "/api/v1/governance/policy-requests", payload);
}

export function reviewPolicyChangeRequest(
  accessToken: string,
  requestId: string,
  action: "approve" | "escalate" | "reject",
  note?: string
) {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/governance/policy-requests/${encodeURIComponent(requestId)}/${action}`,
    { note: note ?? "" }
  );
}

export type BankStatementLineItem = {
  id: string;
  statement_date: string;
  description: string;
  reference: string;
  amount: string;
  direction: "credit" | "debit";
  status: "unmatched" | "matched" | "excluded";
  matched_transaction_id?: string;
};

export type BankReconciliationSummary = {
  statement_lines: BankStatementLineItem[];
  book_transactions: WorkspaceTransactionItem[];
  statement_balance: string;
  cleared_balance: string;
  difference: string;
  unmatched_count: number;
  matched_count: number;
};

export function getBankReconciliation(accessToken: string): Promise<BankReconciliationSummary> {
  return apiFetch<BankReconciliationSummary>("/api/v1/bank/reconciliation", {
    authScope: "workspace",
    accessToken,
  });
}

export function createBankStatementLines(
  accessToken: string,
  lines: {
    statement_date: string;
    description: string;
    reference?: string;
    amount: string;
    direction: "credit" | "debit";
  }[]
) {
  return postWorkspaceMutation(accessToken, "/api/v1/bank/reconciliation/lines", { lines });
}

export function matchBankStatementLine(
  accessToken: string,
  lineId: string,
  matched: boolean,
  transactionId?: string
) {
  return postWorkspaceMutation(
    accessToken,
    `/api/v1/bank/reconciliation/lines/${encodeURIComponent(lineId)}/${matched ? "match" : "unmatch"}`,
    transactionId ? { transaction_id: transactionId } : {}
  );
}

export function setWorkspaceTenantStatus(accessToken: string, id: string, status: "active" | "inactive") {
  return apiFetch<AuthTenant>("/api/v1/tenants/" + encodeURIComponent(id) + "/status", {
    method: "PATCH", authScope: "workspace", accessToken, body: JSON.stringify({status}),
  });
}

export function createWorkspaceTenant(token: string, type: "business" | "branch", name: string, parent_id?: string) {
  return postWorkspaceMutation<AuthTenant>(token, "/api/v1/tenants", { type, name, parent_id });
}

export async function submitBranchPayment(token: string, values: Record<string, string>, file: File) {
  const body = new FormData();
  body.append("receipt", file);
  const { receipt_url } = await apiFetch<{ receipt_url: string }>("/api/v1/subscriptions/receipts", {
    method: "POST", accessToken: token, authScope: "workspace", body,
  });
  return postWorkspaceMutation(token, "/api/v1/subscriptions/payments", {
    tenant_id: values.branch, amount_lkr: values.amount, payment_method: "bank_transfer",
    reference_number: values.reference.trim(), period_months: Number(values.months), receipt_url,
  });
}

export function listWorkspaceTenants(
  accessToken: string
): Promise<{ tenants: AuthTenant[] }> {
  return apiFetch<{ tenants: AuthTenant[] }>("/api/v1/tenants", {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

export function listWorkspaceUsers(
  accessToken: string
): Promise<{ users: AuthUser[] }> {
  return apiFetch<{ users: AuthUser[] }>("/api/v1/users", {
    accessToken,
    authScope: "workspace",
    cache: "no-store",
  });
}

export function workspaceCreateUser(
  accessToken: string,
  payload: {
    send_invitation?: boolean;
    email: string;
    password: string;
    role: string;
    tenant_id?: string;
  }
): Promise<AuthUser> {
  return apiFetch<AuthUser>("/api/v1/users", {
    method: "POST",
    accessToken,
    authScope: "workspace",
    body: JSON.stringify(payload),
  });
}

export function workspaceUpdateUserStatus(
  accessToken: string,
  userId: string,
  status: "active" | "inactive"
): Promise<AuthUser> {
  return apiFetch<AuthUser>(`/api/v1/users/${encodeURIComponent(userId)}/status`, {
    method: "PATCH",
    accessToken,
    authScope: "workspace",
    body: JSON.stringify({ status }),
  });
}

export function workspaceUpdateUserRole(
  accessToken: string,
  userId: string,
  role: string
): Promise<AuthUser> {
  return apiFetch<AuthUser>(`/api/v1/users/${encodeURIComponent(userId)}/role`, {
    method: "PATCH",
    accessToken,
    authScope: "workspace",
    body: JSON.stringify({ role }),
  });
}

export function workspaceResetUserPassword(
  accessToken: string,
  userId: string,
  newPassword: string
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/v1/users/${encodeURIComponent(userId)}/reset-password`,
    {
      method: "POST",
      accessToken,
      authScope: "workspace",
      body: JSON.stringify({ new_password: newPassword }),
    }
  );
}

export function workspaceReassignUserTenant(
  accessToken: string,
  userId: string,
  tenantId: string, role?: string
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>(
    `/api/v1/users/${encodeURIComponent(userId)}/tenant`,
    {
      method: "PATCH",
      accessToken,
      authScope: "workspace",
      body: JSON.stringify({ tenant_id: tenantId, role }),
    }
  );
}

export function getNextDocumentNumber(
  accessToken: string,
  docType: "customer" | "supplier" | "invoice",
): Promise<{ next_number: string }> {
  return apiFetch<{ next_number: string }>(
    `/api/v1/sequences/next?type=${encodeURIComponent(docType)}`,
    {
      authScope: "workspace",
      accessToken,
    },
  );
}

export interface WorkspaceSubscriptionPlan {
  id: string;
  code: string;
  name: string;
  description?: string;
  price_lkr: string;
  billing_interval: string;
  is_active: boolean;
}

export interface WorkspaceSubscriptionPayment {
  id: string;
  tenant_id: string;
  amount_lkr: string;
  payment_method: string;
  reference_number: string;
  period_months: number;
  status: string;
  receipt_url?: string;
  created_at: string;
}

export function listWorkspaceSubscriptionPlans(
  accessToken: string,
): Promise<{ plans: WorkspaceSubscriptionPlan[] }> {
  return apiFetch<{ plans: WorkspaceSubscriptionPlan[] }>("/api/v1/subscriptions/plans", {
    authScope: "workspace",
    accessToken,
  });
}

export function listWorkspaceSubscriptionPayments(
  accessToken: string,
  tenantId?: string,
): Promise<{ payments: WorkspaceSubscriptionPayment[] }> {
  const qs = tenantId ? `?tenant_id=${encodeURIComponent(tenantId)}` : "";
  return apiFetch<{ payments: WorkspaceSubscriptionPayment[] }>(
    `/api/v1/subscriptions/payments${qs}`,
    {
      authScope: "workspace",
      accessToken,
    },
  );
}

export interface ARAgingCustomerRow {
  customer_id: string;
  customer_code: string;
  customer_name: string;
  current: string;
  days_1_30: string;
  days_31_60: string;
  days_61_90: string;
  days_90_plus: string;
  total_outstanding: string;
}

export interface ARAgingReportResponse {
  as_of: string;
  total_current: string;
  total_overdue: string;
  total_outstanding: string;
  customers: ARAgingCustomerRow[];
}

export function getARAgingReport(
  accessToken: string,
  asOf?: string,
): Promise<ARAgingReportResponse> {
  const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : "";
  return apiFetch<ARAgingReportResponse>(`/api/v1/reports/ar-aging${qs}`, {
    authScope: "workspace",
    accessToken,
  });
}

export interface DailyCashCloseItem {
  id: string;
  tenant_id: string;
  close_date: string;
  opening_cash: string;
  cash_inflows: string;
  cash_outflows: string;
  expected_cash: string;
  counted_cash: string;
  variance: string;
  tolerance_lkr: string;
  status: string;
  notes: string;
  closed_by: string;
  closed_by_email?: string;
  approved_by?: string;
  created_at: string;
}

export interface DailyCloseSummaryResponse {
  opening_source?: "drawer" | "ledger" | "closed_snapshot";
  close_date: string;
  opening_cash: string;
  cash_inflows: string;
  cash_outflows: string;
  expected_cash: string;
  net_cash_movement: string;
  cash_receipt_count: number;
  cash_payment_count: number;
  petty_cash_balance: string;
  tolerance_lkr: string;
  unposted_count: number;
  current_close?: DailyCashCloseItem;
  history: DailyCashCloseItem[];
}

export function getDailyCloseSummary(
  accessToken: string,
  date?: string,
): Promise<DailyCloseSummaryResponse> {
  const qs = date ? `?date=${encodeURIComponent(date)}` : "";
  return apiFetch<DailyCloseSummaryResponse>(`/api/v1/daily-close${qs}`, {
    authScope: "workspace",
    accessToken,
  });
}

export function submitDailyClose(
  accessToken: string,
  payload: { close_date: string; counted_cash: string; notes: string },
): Promise<DailyCashCloseItem> {
  return apiFetch<DailyCashCloseItem>("/api/v1/daily-close", {
    method: "POST",
    authScope: "workspace",
    accessToken,
    body: JSON.stringify(payload),
  });
}

export function approveDailyClose(
  accessToken: string,
  closeId: string,
): Promise<DailyCashCloseItem> {
  return apiFetch<DailyCashCloseItem>(
    `/api/v1/daily-close/${encodeURIComponent(closeId)}/approve`,
    {
      method: "POST",
      authScope: "workspace",
      accessToken,
    },
  );
}

export function rejectDailyClose(
  accessToken: string,
  closeId: string,
): Promise<DailyCashCloseItem> {
  return apiFetch<DailyCashCloseItem>(
    `/api/v1/daily-close/${encodeURIComponent(closeId)}/reject`,
    {
      method: "POST",
      authScope: "workspace",
      accessToken,
    },
  );
}

export interface DailyCashOpening {
  funding_journal_state?: "draft" | "pending_approval" | "approved" | "posted" | "cancelled";
  funding_journal_id?: string;
  id: string;
  tenant_id: string;
  open_date: string;
  expected_cash: string;
  counted_cash: string;
  variance: string;
  status: "confirmed" | "pending_approval" | "rejected";
  notes: string;
  opened_by: string;
  reviewed_by?: string;
  created_at: string;
  reviewed_at?: string;
}

export interface DailyCashOpeningSummary {
  ledger_cash_balance?: string;
  open_date: string;
  expected_cash: string;
  current?: DailyCashOpening;
  day_closed: boolean;
  has_posted_movements: boolean;
}

export interface SubmitDailyCashOpeningPayload {
  funding_amount?: string;
  funding_date?: string;
  source?: "recorded" | "opening" | "transfer";
  cash_account_id?: string;
  source_account_id?: string;
  open_date: string;
  counted_cash: string;
  notes: string;
}

export function getDailyCashOpening(accessToken: string, date: string) {
  return apiFetch<DailyCashOpeningSummary>(`/api/v1/daily-opening?date=${encodeURIComponent(date)}`, {
    accessToken, authScope: "workspace",
  });
}

export function submitDailyCashOpening(accessToken: string, payload: SubmitDailyCashOpeningPayload) {
  return apiFetch<DailyCashOpening>("/api/v1/daily-opening", {
    method: "POST", accessToken, authScope: "workspace", body: JSON.stringify(payload),
  });
}

export function reviewDailyCashOpening(accessToken: string, id: string, decision: "approve" | "reject") {
  return apiFetch<DailyCashOpening>(`/api/v1/daily-opening/${encodeURIComponent(id)}/${decision}`, {
    method: "POST", accessToken, authScope: "workspace",
  });
}

export type WorkspaceSettingsPayload = {
  tenant_name: string;
  short_code: string;
  legal_name: string;
  tax_id: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  country: string;
  base_currency: string;
  fiscal_year_start_month: number;
  default_payment_terms_days: number;
  invoice_footer_note: string;
  bank_payment_instructions: string;
  show_tax_id_on_invoices: boolean;
  daily_close_reminder_time: string;
  low_cash_alert_threshold_lkr: string;
  require_receipt_for_expenses: boolean;
};

export type WorkspaceSettingsResponse = {
  tenant_id: string;
  tenant_type: "firm" | "business" | "branch" | string;
  tenant_name: string;
  domain: string;
  settings: WorkspaceSettingsPayload;
};

export function getWorkspaceSettings(
  accessToken: string,
  branchId?: string,
): Promise<WorkspaceSettingsResponse> {
  return apiFetch<WorkspaceSettingsResponse>(
    "/api/v1/workspace/settings" + branchQuery(branchId),
    {
      authScope: "workspace",
      accessToken,
      cache: "no-store",
    },
  );
}

export function updateWorkspaceSettings(
  accessToken: string,
  payload: WorkspaceSettingsPayload,
  branchId?: string,
): Promise<WorkspaceSettingsResponse> {
  return apiFetch<WorkspaceSettingsResponse>(
    "/api/v1/workspace/settings" + branchQuery(branchId),
    {
      method: "PUT",
      authScope: "workspace",
      accessToken,
      body: JSON.stringify(payload),
    },
  );
}

export function getWorkspaceLogo(accessToken: string): Promise<Blob> {
  return apiFetchBlob("/api/v1/workspace/settings/logo", {
    authScope: "workspace",
    accessToken,
    cache: "no-store",
  });
}

export function uploadWorkspaceLogo(accessToken: string, file: File): Promise<void> {
  const formData = new FormData();
  formData.append("file", file);
  return apiFetch<void>("/api/v1/workspace/settings/logo", {
    method: "PUT",
    authScope: "workspace",
    accessToken,
    body: formData,
  });
}
