# Book-Keeper: Entity Relationship Diagram (ERD)

## Overview

This document defines the Entity Relationship Diagram for Book-Keeper's database schema, showing all entities, their attributes, relationships, and cardinality.

---

## Entity Dictionary

### Core Entities

#### 1. Tenants

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Tenant identifier |
| type | TEXT | CHECK | owner, firm, business, branch |
| name | TEXT | NOT NULL | Tenant name |
| parent_id | UUID | FK → tenants.id | Parent tenant for hierarchy |
| domain | TEXT | UNIQUE | Subdomain for tenant |
| status | TEXT | DEFAULT: 'active' | active, inactive, suspended |
| metadata | JSONB | DEFAULT: '{}' | Tenant configuration |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |
| updated_at | TIMESTAMPTZ | DEFAULT: NOW() | Last update timestamp |

**Relationships:**
- 1:N → Users (via tenant_id)
- 1:N → Accounts (via tenant_id)
- 1:N → Journal Entries (via tenant_id)
- 1:N → Invoices (via tenant_id)
- 1:N → Customers (via tenant_id)
- 1:N → Suppliers (via tenant_id)
- 1:N → Transactions (via tenant_id)
- 1:N → Branches (via tenant_id, when type=branch)

#### 2. Users

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | User identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| email | TEXT | NOT NULL | User email |
| password_hash | TEXT | NOT NULL | bcrypt hash (cost 12) |
| role | TEXT | NOT NULL | product_owner, firm_admin, branch_admin, accountant, cashier, salesperson, viewer |
| status | TEXT | DEFAULT: 'active' | active, inactive, pending |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |
| last_login_at | TIMESTAMPTZ | NULL | Last login timestamp |

**Constraints:**
- UNIQUE(tenant_id, email)

**Relationships:**
- N:1 → Tenants (via tenant_id)
- 1:N → Journal Entries (created_by, approved_by, posted_by)

#### 3. Accounts

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Account identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| account_code | TEXT | NOT NULL | From chart of accounts |
| name | TEXT | NOT NULL | Account name |
| type | TEXT | NOT NULL | asset, liability, equity, income, expense |
| opening_balance | DECIMAL(15,2) | DEFAULT: 0 | Opening balance |
| balance | DECIMAL(15,2) | DEFAULT: 0 | Current balance |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |

**Constraints:**
- UNIQUE(tenant_id, account_code)

**Relationships:**
- N:1 → Tenants (via tenant_id)
- 1:N → Journal Line Items (via account_id)
- 1:N → Transactions (via account_id)

---

## Accounting Entities

#### 4. Journal Entries

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Entry identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| date | DATE | NOT NULL | Transaction date |
| description | TEXT | NULL | Entry description |
| reference | TEXT | NULL | External reference |
| state | TEXT | DEFAULT: 'draft' | draft, pending_approval, approved, posted, cancelled |
| total_debits | DECIMAL(15,2) | DEFAULT: 0, CHECK | Sum of debits |
| total_credits | DECIMAL(15,2) | DEFAULT: 0, CHECK | Sum of credits |
| created_by | UUID | FK → users.id, NOT NULL | Creator user |
| approved_by | UUID | FK → users.id | Approving user |
| posted_by | UUID | FK → users.id | Posting user |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |
| approved_at | TIMESTAMPTZ | NULL | Approval timestamp |
| posted_at | TIMESTAMPTZ | NULL | Posting timestamp |

**Constraints:**
- CHECK (total_debits = total_credits)
- CHECK (amounts > 0)

**Relationships:**
- N:1 → Tenants (via tenant_id)
- N:1 → Users (created_by, approved_by, posted_by)
- 1:N → Journal Line Items (via journal_entry_id)
- 1:1 → Transactions (via journal_entry_id)

#### 5. Journal Line Items

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Line item identifier |
| journal_entry_id | UUID | FK → journal_entries.id, NOT NULL, ON DELETE CASCADE | Parent entry |
| account_id | UUID | FK → accounts.id, NOT NULL | Target account |
| amount | DECIMAL(15,2) | NOT NULL, CHECK > 0 | Transaction amount |
| debit_credit | TEXT | NOT NULL | debit or credit |
| description | TEXT | NULL | Line description |
| sort_order | INTEGER | DEFAULT: 0 | Display order |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |

**Relationships:**
- N:1 → Journal Entries (via journal_entry_id)
- N:1 → Accounts (via account_id)

#### 6. Transactions

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Transaction identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| journal_entry_id | UUID | FK → journal_entries.id, NOT NULL | Source entry |
| account_id | UUID | FK → accounts.id, NOT NULL | Target account |
| transaction_date | DATE | NOT NULL | Transaction date |
| amount | DECIMAL(15,2) | NOT NULL | Transaction amount |
| debit_credit | TEXT | NOT NULL | debit or credit |
| batch_number | TEXT | NULL | Batch identifier |
| reference | TEXT | NULL | External reference |
| description | TEXT | NULL | Description |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |

**Relationships:**
- N:1 → Tenants (via tenant_id)
- N:1 → Journal Entries (via journal_entry_id)
- N:1 → Accounts (via account_id)

---

## Business Entities

#### 7. Customers

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Customer identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| code | TEXT | NOT NULL | Customer code |
| name | TEXT | NOT NULL | Customer name |
| email | TEXT | NULL | Contact email |
| phone | TEXT | NULL | Contact phone |
| address | JSONB | NULL | Address data |
| credit_limit | DECIMAL(15,2) | DEFAULT: 0 | Credit limit |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |

**Constraints:**
- UNIQUE(tenant_id, code)

**Relationships:**
- N:1 → Tenants (via tenant_id)
- 1:N → Invoices (via customer_id)

#### 8. Suppliers

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Supplier identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| code | TEXT | NOT NULL | Supplier code |
| name | TEXT | NOT NULL | Supplier name |
| email | TEXT | NULL | Contact email |
| phone | TEXT | NULL | Contact phone |
| address | JSONB | NULL | Address data |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |

**Constraints:**
- UNIQUE(tenant_id, code)

**Relationships:**
- N:1 → Tenants (via tenant_id)
- 1:N → Purchase Invoices (via supplier_id)

#### 9. Invoices

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Invoice identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| invoice_number | TEXT | NOT NULL | Invoice number |
| customer_id | UUID | FK → customers.id, NOT NULL | Customer |
| date | DATE | NOT NULL | Invoice date |
| due_date | DATE | NOT NULL | Due date |
| status | TEXT | DEFAULT: 'draft' | draft, sent, partial, paid, cancelled |
| subtotal | DECIMAL(15,2) | DEFAULT: 0 | Subtotal |
| tax_amount | DECIMAL(15,2) | DEFAULT: 0 | Tax amount |
| total_amount | DECIMAL(15,2) | DEFAULT: 0 | Total amount |
| paid_amount | DECIMAL(15,2) | DEFAULT: 0 | Amount paid |
| created_by | UUID | FK → users.id, NOT NULL | Creator user |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |

**Constraints:**
- UNIQUE(tenant_id, invoice_number)

**Relationships:**
- N:1 → Tenants (via tenant_id)
- N:1 → Customers (via customer_id)
- N:1 → Users (created_by)
- 1:N → Invoice Line Items (via invoice_id)

#### 10. Invoice Line Items

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Line item identifier |
| invoice_id | UUID | FK → invoices.id, NOT NULL, ON DELETE CASCADE | Parent invoice |
| item_description | TEXT | NOT NULL | Item description |
| quantity | DECIMAL(10,2) | DEFAULT: 1 | Quantity |
| unit_price | DECIMAL(15,2) | NOT NULL | Unit price |
| total_amount | DECIMAL(15,2) | NOT NULL | Total amount |
| tax_rate | DECIMAL(5,2) | DEFAULT: 0 | Tax rate |
| tax_amount | DECIMAL(15,2) | DEFAULT: 0 | Tax amount |
| sort_order | INTEGER | DEFAULT: 0 | Display order |

**Relationships:**
- N:1 → Invoices (via invoice_id)

---

## Supporting Entities

#### 11. Chart of Accounts

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Account identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| code | TEXT | NOT NULL | Account code |
| name | TEXT | NOT NULL | Account name |
| type | TEXT | NOT NULL | asset, liability, equity, income, expense |
| is_active | BOOLEAN | DEFAULT: true | Account status |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |

**Constraints:**
- UNIQUE(tenant_id, code)

**Relationships:**
- N:1 → Tenants (via tenant_id)

#### 12. Audit Logs

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Log identifier |
| tenant_id | UUID | NOT NULL | Tenant context |
| user_id | UUID | FK → users.id, NOT NULL | Performing user |
| action | TEXT | NOT NULL | create, update, delete, approve, post, cancel |
| resource_type | TEXT | NOT NULL | Table name |
| resource_id | UUID | NULL | Record ID |
| old_values | JSONB | NULL | Before state |
| new_values | JSONB | NULL | After state |
| ip_address | INET | NULL | Source IP |
| user_agent | TEXT | NULL | Client agent |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Timestamp |

**Relationships:**
- N:1 → Users (via user_id)

#### 13. Notifications

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Notification identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| user_id | UUID | FK → users.id, NOT NULL | Recipient |
| title | TEXT | NOT NULL | Notification title |
| message | TEXT | NOT NULL | Notification message |
| type | TEXT | DEFAULT: 'info' | info, warning, error, success |
| is_read | BOOLEAN | DEFAULT: false | Read status |
| data | JSONB | NULL | Additional data |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |

**Relationships:**
- N:1 → Tenants (via tenant_id)
- N:1 → Users (via user_id)

#### 14. System Settings

| Attribute | Type | Constraints | Description |
|-----------|------|-------------|-------------|
| id | UUID | PK, DEFAULT | Setting identifier |
| tenant_id | UUID | FK → tenants.id, NOT NULL | Owning tenant |
| setting_key | TEXT | NOT NULL | Setting key |
| setting_value | TEXT | NULL | Setting value |
| setting_type | TEXT | DEFAULT: 'string' | string, number, boolean, json |
| created_at | TIMESTAMPTZ | DEFAULT: NOW() | Creation timestamp |
| updated_at | TIMESTAMPTZ | DEFAULT: NOW() | Update timestamp |

**Constraints:**
- UNIQUE(tenant_id, setting_key)

**Relationships:**
- N:1 → Tenants (via tenant_id)

---

## Relationship Diagram

```
┌─────────────────┐
│    tenants      │
│─────────────────│
│ id (PK)         │
│ type            │
│ name            │
│ parent_id (FK)  │
│ domain          │
│ status          │
└─────────────────┘
       │
       │ 1
       │
       │ N
       ▼
┌─────────────────┐     ┌─────────────────┐
│     users       │────►│    tenants      │
│─────────────────│     │─────────────────│
│ id (PK)         │     │ id (PK)         │
│ tenant_id (FK)  │     │─────────────────│
│ email           │     │                 │
│ password_hash   │     │                 │
│ role            │◄─── │                 │
│ status          │     │                 │
└─────────────────┘  1│                 │
       │              │N                 │
       │ N            │                  │
       │              │                  │
       ▼              │                  │
┌─────────────────┐  │                  │
│ journal_entries │  │                  │
│─────────────────│  │                  │
│ id (PK)         │  │                  │
│ tenant_id (FK)◄─┼──┘                  │
│ created_by (FK) │                      │
│ approved_by (FK)│                      │
│ posted_by (FK)  │                      │
│ date            │                      │
│ state           │                      │
│ total_debits    │                      │
│ total_credits   │                      │
└────────┬────────┘                      │
         │ N                               │
         ▼                                 │
┌────────────────────┐                    │
│ journal_line_items │                    │
│────────────────────│                    │
│ id (PK)            │                    │
│ journal_entry_id   │         N          │
│   (FK)             │──────────┐         │
│ account_id (FK)    │          │         │
│ amount             │          │1        │
│ debit_credit       │          ▼         │
│ description        │─────────────────┐   │
└────────────────────┘                │   │
              │ N                     │   │
              ▼                       │   │
       ┌─────────────┐                │   │
       │  accounts   │◄─────────────┘   │
       │─────────────│                    │
       │ id (PK)     │                    │
       │ tenant_id   │◄───────────────────┘
       │ account_code│
       │ name        │
       │ type        │
       │ balance     │
       └─────────────┘
              │ 1 N
              │
              │
              ▼
        ┌─────────────┐
        │ tenants     │
        │─────────────│
        │ id (PK)     │
        │─────────────┘

┌─────────────────┐     ┌─────────────────┐
│   customers     │────►│    tenants      │
│─────────────────│     │─────────────────│
│ id (PK)         │     │ id (PK)         │
│ tenant_id (FK)  │◄─── │                 │
│ name            │     │                 │
│ code            │     │                 │
└────────┬────────┘     │                 │
         │ N            │                 │
         ▼              │                 │
    ┌──────────┐        │                 │
    │ invoices │        │                 │
    │──────────│        │                 │
    │ id (PK)  │        │                 │
    │ tenant_id│◄───────┘                 │
    │ customer_│                      N    │
    │   id (FK)│                      │    │
    └────┬─────┘                      │    │
         │ N                           │    │
         ▼                             │    │
    ┌───────────────┐                  │    │
    │ invoice_line_ │                  │    │
    │    items      │◄─────────────────┘    │
    │───────────────│                       │
    │ id (PK)       │                       │
    │ invoice_id (FK)│                      │
    │───────────────┘                       │
                                            │
┌───────────────────────────────┐          │
│         transactions          │◄─────────┘
│───────────────────────────────│
│ id (PK)                       │
│ tenant_id (FK) ───────────────┐
│ journal_entry_id (FK)         │
│ account_id (FK)               │
│ amount                        │
│ debit_credit                  │
└───────────────────────────────┘
```

---

## Cardinality Summary

| Relationship | Cardinality | Description |
|-------------|-------------|-------------|
| tenants → users | 1:N | One tenant has many users |
| tenants → accounts | 1:N | One tenant has many accounts |
| tenants → journal_entries | 1:N | One tenant has many journal entries |
| tenants → invoices | 1:N | One tenant has many invoices |
| tenants → customers | 1:N | One tenant has many customers |
| tenants → suppliers | 1:N | One tenant has many suppliers |
| journal_entries → journal_line_items | 1:N | One entry has many line items |
| journal_entries → transactions | 1:1 | One entry creates one transaction batch |
| accounts → journal_line_items | 1:N | One account has many line items |
| customers → invoices | 1:N | One customer has many invoices |
| invoices → invoice_line_items | 1:N | One invoice has many line items |

---

## Index Strategy

### Primary Key Indexes (Automatic)
All PK columns have auto-created btree indexes.

### Foreign Key Indexes
```sql
CREATE INDEX idx_users_tenant_id ON users(tenant_id);
CREATE INDEX idx_accounts_tenant_id ON accounts(tenant_id);
CREATE INDEX idx_journal_entries_tenant_id ON journal_entries(tenant_id);
CREATE INDEX idx_journal_entries_created_by ON journal_entries(created_by);
CREATE INDEX idx_journal_entries_approved_by ON journal_entries(approved_by);
CREATE INDEX idx_journal_entries_posted_by ON journal_entries(posted_by);
CREATE INDEX idx_journal_line_items_journal_entry_id ON journal_line_items(journal_entry_id);
CREATE INDEX idx_journal_line_items_account_id ON journal_line_items(account_id);
CREATE INDEX idx_transactions_journal_entry_id ON transactions(journal_entry_id);
CREATE INDEX idx_invoices_tenant_id ON invoices(tenant_id);
CREATE INDEX idx_invoices_customer_id ON invoices(customer_id);
CREATE INDEX idx_customers_tenant_id ON customers(tenant_id);
```

### Tenant Isolation Indexes
```sql
CREATE INDEX idx_transactions_tenant_date ON transactions(tenant_id, transaction_date DESC);
CREATE INDEX idx_journal_entries_tenant_state ON journal_entries(tenant_id, state);
CREATE INDEX idx_invoices_tenant_status ON invoices(tenant_id, status);
```

### Search Indexes
```sql
CREATE INDEX idx_customers_tenant_search ON customers USING gin(to_tsvector('english', name));
```

---

## Row-Level Security Policies

All tenant-scoped tables have RLS enabled with policies:

```sql
-- Base tenant isolation
CREATE POLICY tenant_isolation ON journal_entries
  USING (tenant_id = current_setting('app.tenant_id')::UUID)
  WITH CHECK (tenant_id = current_setting('app.tenant_id')::UUID);

-- Role-based access
CREATE POLICY admin_access ON journal_entries
  USING (
    tenant_id = current_setting('app.tenant_id')::UUID
    AND EXISTS (
      SELECT 1 FROM users
      WHERE id = current_setting('app.user_id')::UUID
      AND tenant_id = current_setting('app.tenant_id')::UUID
      AND role IN ('branch_admin', 'accountant', 'product_owner')
    )
  );

CREATE POLICY viewer_readonly ON journal_entries
  USING (
    tenant_id = current_setting('app.tenant_id')::UUID
    AND EXISTS (
      SELECT 1 FROM users
      WHERE id = current_setting('app.user_id')::UUID
      AND tenant_id = current_setting('app.tenant_id')::UUID
      AND role = 'viewer'
    )
  );
```

---

## Data Flow Patterns

### Journal Entry Creation Flow

```
User → Auth Middleware → Set tenant_id context →
Create Journal Entry → Validate Balance →
Create Line Items → Update Account Balances →
Save Entry (state: draft)
```

### Posting Flow

```
User → Auth Middleware → Set tenant_id context →
Submit for Approval (state: pending_approval) →
Approve (state: approved) →
Post (state: posted) →
Lock entry from further changes →
Update materialized views
```

### Invoice Creation Flow

```
User → Auth Middleware → Set tenant_id context →
Create Invoice → Create Invoice Line Items →
Create Journal Entry (Sales/Purchase) →
Update Receivables/Payables →
Save Invoice
```

### Payment Processing Flow

```
Receive Payment → Create Journal Entry →
Debit Bank Account → Credit Accounts Receivable →
Update Invoice Status →
Mark as Paid/Partial
```