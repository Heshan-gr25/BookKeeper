export interface HealthResponse {
  status: string;
  service: string;
  env: string;
  timestamp: string;
}

export type ApiRole =
  | "product_owner"
  | "firm_admin"
  | "business_owner"
  | "branch_admin"
  | "accountant"
  | "cashier"
  | "salesperson"
  | "viewer";

export interface AuthUser {
  invitation_state?: "valid" | "expired" | "replacement_required";
  invitation?: { delivery: "sent" | "manual"; token?: string };
  id: string;
  tenant_id: string;
  tenant_name?: string;
  tenant_domain?: string;
  email: string;
  role: ApiRole;
  status: string;
  permissions?: string[];
  locked_until?: string | null;
  must_change_password?: boolean;
  mfa_enabled?: boolean;
  created_at?: string;
  last_login_at?: string | null;
}

export interface AuthTenant {
  parent_id?: string;
  id: string;
  type: string;
  name: string;
  domain?: string;
  status: string;
  metadata?: Record<string, unknown>;
}

export interface AuthTokensResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: AuthUser;
  tenant: AuthTenant;
}

export interface MeResponse {
  user: AuthUser;
  tenant: AuthTenant;
}

export interface PageQuery {
 from_date?:string;
 to_date?:string;
 view?:string;
 collectible?:boolean;
 purpose?:string;
 invoice_id?:string;
 customer_id?: string;
 supplier_id?: string;
  limit?: number;
  offset?: number;
  search?: string;
  status?: string;
}

export interface PageMeta {
  limit: number;
  offset: number;
  total: number;
  has_more: boolean;
}

export interface ApiErrorDetails {
  code?: string;
  error?: string;
  message?: string;
  [key: string]: unknown;
}

export interface AuditLogItem {
  country?: string;
  previous_country?: string;
  tenant_name?: string;
  firm_name?: string;
  user_agent?: string;
  id: string;
  tenant_id: string;
  event_type: string;
  actor_id?: string;
  actor_email: string;
  actor_role: string;
  resource_type: string;
  resource_id: string;
  action: string;
  status: string;
  ip_address?: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface SubscriptionItem {
  id: string;
  tenant_id: string;
  plan: "starter" | "professional" | "business" | "enterprise" | string;
  status: "active" | "past_due" | "expired" | "cancelled" | "suspended" | string;
  monthly_price_lkr: string;
  current_period_start: string;
  current_period_end: string;
  read_only: boolean;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionPaymentItem {
  id: string;
  subscription_id: string;
  tenant_id: string;
  amount_lkr: string;
  payment_method: string;
  reference_number: string;
  receipt_url?: string;
  period_months?: number;
  status?: "pending" | "verified" | "rejected" | string;
  verified_by?: string;
  verified_at?: string;
  rejection_reason?: string;
  paid_at?: string;
  created_at?: string;
}

export interface SubscriptionPlanItem {
  id: string;
  label: string;
  price_lkr: string;
  billing_model?: "per_branch" | "flat" | "custom" | string;
  summary: string;
  is_active?: boolean;
  sort_order?: number;
}

export interface AdminSubscriptionSummary {
  tenant_id: string;
  firm_name: string;
  domain: string;
  tenant_status: string;
  subscription_id?: string | null;
  plan: string;
  status: string;
  monthly_price_lkr: string;
  current_period_end?: string | null;
  pending_payments_count: number;
}

export interface TenantInspectResponse {
  node: {
    id: string;
    type: "firm" | "business" | "branch" | string;
    name: string;
    domain: string;
    status: string;
    parent_id?: string | null;
    max_businesses?: number | null;
    max_branches?: number | null;
    max_users?: number | null;
    created_at: string;
  };
  breadcrumbs: Array<{ id: string; name: string; type: string }>;
  children: Array<{
    id: string;
    type: string;
    name: string;
    domain: string;
    status: string;
    child_count: number;
    user_count: number;
    subscription_status: string;
    created_at: string;
  }>;
  kpis: {
    children_count: number;
    total_users: number;
    active_users: number;
    accounts_count: number;
    invoices_count: number;
    sales_total_lkr: string;
    collected_lkr: string;
    journal_entries_count: number;
    audit_events_30d: number;
  };
  users: Array<{
    id: string;
    tenant_id: string;
    tenant_name: string;
    email: string;
    role: string;
    status: string;
    last_login_at?: string | null;
    locked_until?: string | null;
    created_at: string;
  }>;
  accounts: Array<{
    id: string;
    tenant_name: string;
    account_code: string;
    name: string;
    account_type: string;
    opening_balance: string;
    is_active: boolean;
  }>;
  invoices: Array<{
    id: string;
    tenant_name: string;
    invoice_number: string;
    invoice_date: string;
    due_date: string;
    status: string;
    total_amount: string;
    paid_amount: string;
  }>;
  journals: Array<{
    id: string;
    tenant_name: string;
    book_name: string;
    reference: string;
    entry_date: string;
    description: string;
    state: string;
    created_at: string;
  }>;
  audit_logs: Array<{
    id: string;
    tenant_name: string;
    event_type: string;
    actor_email: string;
    actor_role: string;
    resource_type: string;
    resource_id: string;
    action: string;
    status: string;
    before_json?: unknown;
    after_json?: unknown;
    created_at: string;
  }>;
  subscription?: {
    id: string;
    plan: string;
    status: string;
    monthly_price_lkr: string;
    current_period_start: string;
    current_period_end: string;
  } | null;
}

export interface WorkspaceAccountItem {
 book_purpose?: "" | "cash" | "bank" | "petty_cash";
  id: string;
  code: string;
  name: string;
  type: string;
  opening_balance: string;
  current_balance?: string;
  is_active: boolean;
}

export interface WorkspaceJournalItem {
  id: string;
  reference: string;
  description: string;
  entry_date: string;
  state: string;
  book_type: string;
  amount: string;
}

export interface WorkspaceCustomerItem {
  id: string;
  code: string;
  name: string;
  email: string;
  phone: string;
  credit_limit: string | null;
  open_invoices: number;
  outstanding: string;
  is_active: boolean;
}

export interface WorkspaceInvoiceItem {
 customer_id: string;
  invoice_type?: "cash" | "credit";
  pending_amount?: string;
 pending_cheque_amount?: string;
  discount_amount?: string;
  available_to_collect?: string;
  id: string;
  invoice_number: string;
  customer_name: string;
  invoice_date: string;
  due_date: string;
  status: string;
  total_amount: string;
  paid_amount: string;
  outstanding: string;
}

export interface WorkspaceTransactionItem {
 movement_kind?: string;
  book_debits?: string;
  book_credits?: string;
  id: string;
  journal_entry_id?: string;
  reference: string;
  description: string;
  transaction_date: string;
  book_type: string;
  state: string;
  amount: string;
  created_at?: string;
}

export interface ApprovalRequestItem {
  id: string;
  entity_type: string;
  entity_id: string;
  submitted_by?: string;
  self_approvable?: boolean;
  state: string;
  summary: string;
  amount_lkr: string;
  submitted_at: string;
  rejection_reason?: string;
}

export interface SubmitWorkspaceApprovalInput {
  entity_type: "journal_entry";
  entity_id: string;
  summary?: string;
  amount_lkr: string;
}

export interface JournalWorkflowResult {
  id: string;
  state: string;
}
