# Book-Keeper: Data Models

## Overview

This document defines the Go data models and corresponding database schema for Book-Keeper's core entities.

---

## User Model

### Go Struct

```go
type User struct {
    ID          uuid.UUID `json:"id" db:"id"`
    TenantID    uuid.UUID `json:"tenant_id" db:"tenant_id"`
    Email       string    `json:"email" db:"email"`
    PasswordHash string   `json:"-" db:"password_hash"`
    Role        Role      `json:"role" db:"role"`
    Status      Status    `json:"status" db:"status"`
    CreatedAt   time.Time `json:"created_at" db:"created_at"`
    LastLoginAt *time.Time `json:"last_login_at" db:"last_login_at"`
}

type Role string

const (
    RoleProductOwner Role = "product_owner"
    RoleFirmAdmin    Role = "firm_admin"
    RoleBranchAdmin  Role = "branch_admin"
    RoleAccountant   Role = "accountant"
    RoleCashier      Role = "cashier"
    RoleSalesperson  Role = "salesperson"
    RoleViewer       Role = "viewer"
)

type Status string

const (
    StatusActive   Status = "active"
    StatusInactive Status = "inactive"
    StatusPending  Status = "pending"
)
```

### Database Schema

```sql
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('product_owner', 'firm_admin', 'branch_admin', 'accountant', 'cashier', 'salesperson', 'viewer')),
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'pending')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_login_at TIMESTAMP WITH TIME ZONE,
    UNIQUE(tenant_id, email)
);

CREATE INDEX idx_users_tenant_id ON users(tenant_id);
CREATE INDEX idx_users_email ON users(email);
```

---

## Tenant Model

### Go Struct

```go
type Tenant struct {
    ID          uuid.UUID          `json:"id" db:"id"`
    Type        TenantType         `json:"type" db:"type"`
    Name        string             `json:"name" db:"name"`
    ParentID    *uuid.UUID         `json:"parent_id,omitempty" db:"parent_id"`
    Domain      string             `json:"domain,omitempty" db:"domain"`
    Status      TenantStatus       `json:"status" db:"status"`
    Metadata    map[string]any     `json:"metadata,omitempty" db:"metadata"`
    CreatedAt   time.Time          `json:"created_at" db:"created_at"`
    UpdatedAt   time.Time          `json:"updated_at" db:"updated_at"`
}

type TenantType string

const (
    TenantTypeOwner   TenantType = "owner"
    TenantTypeFirm    TenantType = "firm"
    TenantTypeBusiness TenantType = "business"
    TenantTypeBranch  TenantType = "branch"
)

type TenantStatus string

const (
    TenantStatusActive   TenantStatus = "active"
    TenantStatusInactive TenantStatus = "inactive"
    TenantStatusSuspended TenantStatus = "suspended"
)
```

### Database Schema

```sql
CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL CHECK (type IN ('owner', 'firm', 'business', 'branch')),
    name TEXT NOT NULL,
    parent_id UUID REFERENCES tenants(id),
    domain TEXT UNIQUE,
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_tenants_parent ON tenants(parent_id);
CREATE INDEX idx_tenants_domain ON tenants(domain);
CREATE INDEX idx_tenants_type ON tenants(type);
```

---

## Branch Model

### Go Struct

```go
type Branch struct {
    ID        uuid.UUID `json:"id" db:"id"`
    TenantID  uuid.UUID `json:"tenant_id" db:"tenant_id"`
    BusinessID uuid.UUID `json:"business_id" db:"business_id"`
    Code      string    `json:"code" db:"code"`
    Name      string    `json:"name" db:"name"`
    Timezone  string    `json:"timezone" db:"timezone"`
    Currency  string    `json:"currency" db:"currency"`
    CreatedAt time.Time `json:"created_at" db:"created_at"`
}
```

### Database Schema

```sql
CREATE TABLE branches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    business_id UUID REFERENCES tenants(id),
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    timezone TEXT DEFAULT 'Asia/Colombo',
    currency TEXT DEFAULT 'LKR',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(tenant_id, code)
);

CREATE INDEX idx_branches_tenant ON branches(tenant_id);
CREATE INDEX idx_branches_business ON branches(business_id);
```

---

## Chart of Accounts Model

### Go Struct

```go
type ChartOfAccount struct {
    ID       uuid.UUID `json:"id" db:"id"`
    TenantID uuid.UUID `json:"tenant_id" db:"tenant_id"`
    Code     string    `json:"code" db:"code"`
    Name     string    `json:"name" db:"name"`
    Type     AccountType `json:"type" db:"type"`
    IsActive bool      `json:"is_active" db:"is_active"`
    CreatedAt time.Time `json:"created_at" db:"created_at"`
}

type AccountType string

const (
    AccountTypeAsset       AccountType = "asset"
    AccountTypeLiability   AccountType = "liability"
    AccountTypeEquity      AccountType = "equity"
    AccountTypeIncome      AccountType = "income"
    AccountTypeExpense     AccountType = "expense"
)
```

### Database Schema

```sql
CREATE TABLE chart_of_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense')),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(tenant_id, code)
);

CREATE INDEX idx_coa_tenant ON chart_of_accounts(tenant_id);
CREATE INDEX idx_coa_type ON chart_of_accounts(type);
```

---

## Account Model

### Go Struct

```go
type Account struct {
    ID           uuid.UUID `json:"id" db:"id"`
    TenantID     uuid.UUID `json:"tenant_id" db:"tenant_id"`
    AccountCode  string    `json:"account_code" db:"account_code"`
    Name         string    `json:"name" db:"name"`
    Type         AccountType `json:"type" db:"type"`
    OpeningBalance decimal.Decimal `json:"opening_balance" db:"opening_balance"`
    Balance      decimal.Decimal `json:"balance" db:"balance"`
    CreatedAt    time.Time `json:"created_at" db:"created_at"`
}
```

### Database Schema

```sql
CREATE TABLE accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    account_code TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense')),
    opening_balance DECIMAL(15,2) DEFAULT 0,
    balance DECIMAL(15,2) DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(tenant_id, account_code)
);

CREATE INDEX idx_accounts_tenant ON accounts(tenant_id);
CREATE INDEX idx_accounts_type ON accounts(type);
```

---

## Journal Entry Model

### Go Struct

```go
type JournalEntry struct {
    ID          uuid.UUID `json:"id" db:"id"`
    TenantID    uuid.UUID `json:"tenant_id" db:"tenant_id"`
    Date        time.Time `json:"date" db:"date"`
    Description string    `json:"description" db:"description"`
    State       State     `json:"state" db:"state"`
    TotalDebits  decimal.Decimal `json:"total_debits" db:"total_debits"`
    TotalCredits decimal.Decimal `json:"total_credits" db:"total_credits"`
    CreatedBy   uuid.UUID `json:"created_by" db:"created_by"`
    ApprovedBy  *uuid.UUID `json:"approved_by,omitempty" db:"approved_by"`
    PostedBy    *uuid.UUID `json:"posted_by,omitempty" db:"posted_by"`
    CreatedAt   time.Time `json:"created_at" db:"created_at"`
    ApprovedAt  *time.Time `json:"approved_at,omitempty" db:"approved_at"`
    PostedAt    *time.Time `json:"posted_at,omitempty" db:"posted_at"`
}

type State string

const (
    StateDraft            State = "draft"
    StatePendingApproval  State = "pending_approval"
    StateApproved         State = "approved"
    StatePosted           State = "posted"
    StateCancelled        State = "cancelled"
)
```

### Database Schema

```sql
CREATE TABLE journal_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    date DATE NOT NULL,
    description TEXT,
    state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'pending_approval', 'approved', 'posted', 'cancelled')),
    total_debits DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_credits DECIMAL(15,2) NOT NULL DEFAULT 0,
    created_by UUID NOT NULL REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    posted_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    approved_at TIMESTAMP WITH TIME ZONE,
    posted_at TIMESTAMP WITH TIME ZONE,
    CHECK (total_debits = total_credits)
);

CREATE INDEX idx_journal_entries_tenant ON journal_entries(tenant_id);
CREATE INDEX idx_journal_entries_state ON journal_entries(state);
CREATE INDEX idx_journal_entries_date ON journal_entries(date);
CREATE INDEX idx_journal_entries_created_by ON journal_entries(created_by);
```

---

## Journal Line Item Model

### Go Struct

```go
type JournalLineItem struct {
    ID          uuid.UUID    `json:"id" db:"id"`
    JournalEntryID uuid.UUID  `json:"journal_entry_id" db:"journal_entry_id"`
    AccountID   uuid.UUID    `json:"account_id" db:"account_id"`
    Amount      decimal.Decimal `json:"amount" db:"amount"`
    DebitCredit DebitCredit  `json:"debit_credit" db:"debit_credit"`
    Description string       `json:"description" db:"description"`
    SortOrder   int          `json:"sort_order" db:"sort_order"`
}

type DebitCredit string

const (
    DebitCreditDebit  DebitCredit = "debit"
    DebitCreditCredit DebitCredit = "credit"
)
```

### Database Schema

```sql
CREATE TABLE journal_line_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    account_id UUID NOT NULL REFERENCES accounts(id),
    amount DECIMAL(15,2) NOT NULL CHECK (amount > 0),
    debit_credit TEXT NOT NULL CHECK (debit_credit IN ('debit', 'credit')),
    description TEXT,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_journal_line_items_journal_entry ON journal_line_items(journal_entry_id);
CREATE INDEX idx_journal_line_items_account ON journal_line_items(account_id);
CREATE INDEX idx_journal_line_items_sort ON journal_line_items(journal_entry_id, sort_order);
```

---

## Transaction Model

### Go Struct

```go
type Transaction struct {
    ID           uuid.UUID `json:"id" db:"id"`
    TenantID     uuid.UUID `json:"tenant_id" db:"tenant_id"`
    JournalEntryID uuid.UUID `json:"journal_entry_id" db:"journal_entry_id"`
    AccountID    uuid.UUID `json:"account_id" db:"account_id"`
    Amount       decimal.Decimal `json:"amount" db:"amount"`
    DebitCredit  DebitCredit `json:"debit_credit" db:"debit_credit"`
    BatchNumber  string    `json:"batch_number" db:"batch_number"`
    Reference    string    `json:"reference" db:"reference"`
    Description  string    `json:"description" db:"description"`
    CreatedAt    time.Time `json:"created_at" db:"created_at"`
}
```

### Database Schema

```sql
CREATE TABLE transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    journal_entry_id UUID NOT NULL REFERENCES journal_entries(id),
    account_id UUID NOT NULL REFERENCES accounts(id),
    amount DECIMAL(15,2) NOT NULL,
    debit_credit TEXT NOT NULL CHECK (debit_credit IN ('debit', 'credit')),
    batch_number TEXT,
    reference TEXT,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_transactions_tenant ON transactions(tenant_id);
CREATE INDEX idx_transactions_journal_entry ON transactions(journal_entry_id);
CREATE INDEX idx_transactions_account ON transactions(account_id);
CREATE INDEX idx_transactions_date ON transactions(date);
CREATE INDEX idx_transactions_batch ON transactions(batch_number);
```

---

## Invoice Model

### Go Struct

```go
type Invoice struct {
    ID          uuid.UUID `json:"id" db:"id"`
    TenantID    uuid.UUID `json:"tenant_id" db:"tenant_id"`
    InvoiceNumber string  `json:"invoice_number" db:"invoice_number"`
    CustomerID  uuid.UUID `json:"customer_id" db:"customer_id"`
    Date        time.Time `json:"date" db:"date"`
    DueDate     time.Time `json:"due_date" db:"due_date"`
    Status      InvoiceStatus `json:"status" db:"status"`
    Subtotal    decimal.Decimal `json:"subtotal" db:"subtotal"`
    TaxAmount   decimal.Decimal `json:"tax_amount" db:"tax_amount"`
    TotalAmount decimal.Decimal `json:"total_amount" db:"total_amount"`
    PaidAmount  decimal.Decimal `json:"paid_amount" db:"paid_amount"`
    CreatedAt   time.Time `json:"created_at" db:"created_at"`
}

type InvoiceStatus string

const (
    InvoiceStatusDraft     InvoiceStatus = "draft"
    InvoiceStatusSent      InvoiceStatus = "sent"
    InvoiceStatusPartial   InvoiceStatus = "partial"
    InvoiceStatusPaid      InvoiceStatus = "paid"
    InvoiceStatusCancelled InvoiceStatus = "cancelled"
)
```

### Database Schema

```sql
CREATE TABLE invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    invoice_number TEXT NOT NULL,
    customer_id UUID NOT NULL REFERENCES customers(id),
    date DATE NOT NULL,
    due_date DATE NOT NULL,
    status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'partial', 'paid', 'cancelled')),
    subtotal DECIMAL(15,2) NOT NULL DEFAULT 0,
    tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    paid_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(tenant_id, invoice_number)
);

CREATE INDEX idx_invoices_tenant ON invoices(tenant_id);
CREATE INDEX idx_invoices_customer ON invoices(customer_id);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_date ON invoices(date);
CREATE INDEX idx_invoices_due_date ON invoices(due_date);
```

---

## Customer Model

### Go Struct

```go
type Customer struct {
    ID        uuid.UUID `json:"id" db:"id"`
    TenantID  uuid.UUID `json:"tenant_id" db:"tenant_id"`
    Code      string    `json:"code" db:"code"`
    Name      string    `json:"name" db:"name"`
    Email     string    `json:"email" db:"email"`
    Phone     string    `json:"phone" db:"phone"`
    Address   map[string]any `json:"address" db:"address"`
    CreatedAt time.Time `json:"created_at" db:"created_at"`
}
```

### Database Schema

```sql
CREATE TABLE customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    address JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(tenant_id, code)
);

CREATE INDEX idx_customers_tenant ON customers(tenant_id);
CREATE INDEX idx_customers_name ON customers(name);
CREATE INDEX idx_customers_email ON customers(email);
CREATE INDEX idx_customers_search ON customers USING gin(to_tsvector('english', name));
```

---

## Supplier Model

### Go Struct

```go
type Supplier struct {
    ID        uuid.UUID `json:"id" db:"id"`
    TenantID  uuid.UUID `json:"tenant_id" db:"tenant_id"`
    Code      string    `json:"code" db:"code"`
    Name      string    `json:"name" db:"name"`
    Email     string    `json:"email" db:"email"`
    Phone     string    `json:"phone" db:"phone"`
    Address   map[string]any `json:"address" db:"address"`
    CreatedAt time.Time `json:"created_at" db:"created_at"`
}
```

### Database Schema

```sql
CREATE TABLE suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    address JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(tenant_id, code)
);

CREATE INDEX idx_suppliers_tenant ON suppliers(tenant_id);
CREATE INDEX idx_suppliers_name ON suppliers(name);
CREATE INDEX idx_suppliers_email ON suppliers(email);
```

---

## Audit Log Model

### Go Struct

```go
type AuditLog struct {
    ID          uuid.UUID `json:"id" db:"id"`
    TenantID    uuid.UUID `json:"tenant_id" db:"tenant_id"`
    UserID      uuid.UUID `json:"user_id" db:"user_id"`
    Action      AuditAction `json:"action" db:"action"`
    ResourceType string    `json:"resource_type" db:"resource_type"`
    ResourceID  uuid.UUID `json:"resource_id" db:"resource_id"`
    OldValues   map[string]any `json:"old_values" db:"old_values"`
    NewValues   map[string]any `json:"new_values" db:"new_values"`
    IPAddress   string        `json:"ip_address" db:"ip_address"`
    UserAgent   string        `json:"user_agent" db:"user_agent"`
    CreatedAt   time.Time     `json:"created_at" db:"created_at"`
}

type AuditAction string

const (
    AuditActionCreate   AuditAction = "create"
    AuditActionUpdate   AuditAction = "update"
    AuditActionDelete   AuditAction = "delete"
    AuditActionApprove  AuditAction = "approve"
    AuditActionPost     AuditAction = "post"
)
```

### Database Schema

```sql
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id),
    action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete', 'approve', 'post')),
    resource_type TEXT NOT NULL,
    resource_id UUID,
    old_values JSONB,
    new_values JSONB,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_tenant ON audit_logs(tenant_id);
CREATE INDEX idx_audit_logs_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at DESC);
```

---

## Data Flow Diagram

```
┌─────────────────┐
│      User       │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Auth Service  │─── JWT Token ───► Client
└────────┬────────┘
         │ (tenant context)
         ▼
┌─────────────────┐
│   API Handler   │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Service       │
│   (Business)    │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Repository    │
│   (Data Access) │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Database      │
│   (PostgreSQL)  │
└─────────────────┘
```

---

## Model Relationships

| Model | Relationships |
|-------|--------------|
| User | Belongs to Tenant, Creates Journal Entries |
| Tenant | Has many Users, Branches, Accounts, Journals, Invoices |
| Branch | Belongs to Business (Tenant), Has Users |
| Account | Belongs to Tenant, Has many Transactions |
| JournalEntry | Belongs to Tenant, Has many LineItems, one Transaction |
| JournalLineItem | Belongs to JournalEntry, links to Account |
| Transaction | Belongs to Tenant, links to JournalEntry and Account |
| Invoice | Belongs to Tenant, belongs to Customer |
| Customer | Belongs to Tenant, has many Invoices |
| Supplier | Belongs to Tenant, linked to Transactions |
| AuditLog | Logs all changes to tenant-scoped resources |

---

## Default Records

### Default Chart of Accounts for Sri Lanka

Each tenant receives these default accounts on creation:

| Code | Name | Type | Category |
|------|------|------|----------|
| 1-0-001 | Cash in Hand | Asset | Current Asset |
| 1-0-002 | Bank Balance | Asset | Current Asset |
| 1-0-003 | Accounts Receivable | Asset | Current Asset |
| 2-0-001 | Accounts Payable | Liability | Current Liability |
| 2-0-002 | Bank Overdraft | Liability | Current Liability |
| 3-0-001 | Share Capital | Equity | Shareholders' Equity |
| 3-0-002 | Retained Earnings | Equity | Shareholders' Equity |
| 4-0-001 | Sales Revenue | Income | Operating Income |
| 5-0-001 | Office Expenses | Expense | Operating Expense |
| 5-0-002 | Bank Fees | Expense | Operating Expense |
| 5-0-003 | Miscellaneous Expenses | Expense | Operating Expense |