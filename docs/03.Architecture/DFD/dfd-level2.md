# Book-Keeper: Level 2 Data Flow Diagram (DFD)

## Overview

This document defines the Level 2 Data Flow Diagram for Book-Keeper, decomposing the processes from Level 1 into their detailed sub-processes and specific data flows. Level 2 provides the granular operational view needed for implementation.

---

## Process Decomposition

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                    LEVEL 2 DATA FLOW DIAGRAM                                          │
│                                                                                         │
│  External Entities: Client, Bank API, Tax Authority                                   │
│                                                                                         │
│  ┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐               │
│  │     Client      │       │    Bank API     │       │   Tax Authority │               │
│  └────────┬────────┘       └────────┬────────┘       └────────┬────────┘               │
│           │                         │                         │                         │
└─────────────────────────┬─────────────────┬───────────────────────────────┬─────────────┘
                            ▼                 ▼                             ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                           BOOK-KEEPER SYSTEM                                            │
│                                                                                         │
│  PROCESS 1: AUTH & USER MANAGEMENT                                                       │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                   │
│  │   1.1       │  │   1.2       │  │   1.3       │  │   1.4       │                   │
│  │Registration │  │Authentication│  │Session Mgmt │  │Permission Mgmt│                   │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘                   │
│         │                │                │                │                            │
│  ┌──────▼──────┐ ┌──────▼──────┐ ┌──────▼──────┐ ┌──────▼──────┐                    │
│  │  1.5        │ │  1.6        │ │  1.7        │ │  1.8        │                    │
│  │ Tenant Mgmt │ │Password Mgmt│ │Token Mgmt   │ │Role Mgmt    │                    │
│  └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘                    │
│                                                                                         │
│  PROCESS 2: ACCOUNTING ENGINE                                                          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                   │
│  │   2.1       │  │   2.2       │  │   2.3       │  │   2.4       │                   │
│  │Journal Entry │ │Invoice Ops  │  │Transactions │  │Reporting    │                   │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘                   │
│         │                │                │                │                            │
│  ┌──────▼──────┐ ┌──────▼──────┐ ┌──────▼──────┐ ┌──────▼──────┐                    │
│  │  2.5        │ │  2.6        │ │  2.7        │ │  2.8        │                    │
│  │Reconciliation│ │Payments     │ │Period Close │ │Export       │                    │
│  └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘                    │
│                                                                                         │
│  PROCESS 3: BUSINESS OPERATIONS                                                          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                   │
│  │   3.1       │  │   3.2       │  │   3.3       │  │   3.4       │                   │
│  │Customer Mgmt│  │Supplier Mgmt│  │Invoice Gen  │  │Analytics    │                   │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘                   │
│         │                │                │                │                            │
│  ┌──────▼──────┐ ┌──────▼──────┐ ┌──────▼──────┐ ┌──────▼──────┐                    │
│  │  3.5        │ │  3.6        │ │  3.7        │ │  3.8        │                    │
│  │Payments     │ │Purchases    │ │Reports      │ │Notifications│                    │
│  └─────────────┘ └─────────────┘ └─────────────┘ └─────────────┘                    │
│                                                                                         │
│  DATA STORES:                                                                           │
│  DS1: Users/Tenants  DS2: Accounting      DS3: Business      DS4: Cache                 │
└─────────────────────────────────────────────────────────────────────────────────────────┘

```

---

## Detailed Process: 1.1 User Registration Subsystem

### 1.1.1 Validate Email Address

| Step | Action | Data Store | Data Flow |
|------|--------|------------|-----------|
| 1 | Receive registration request | - | D1 (Client → System) |
| 2 | Check email format validation | - | - |
| 3 | Query DS1 users table: `WHERE email = :input` | DS1 | D3.1 (Read) |
| 4 | Check tenant availability | DS1 | D3.2 (Read) |
| 5 | Generate validation token | - | - |
| 6 | Store pending user record | DS1 | D3.3 (Write) |

### 1.1.2 Generate Verification Token

```
System
 ├── Generate UUID v4 token
 ├── Store token with expiry (24h)
 ├── Hash token with SHA-256
 └── Save to verification_tokens table
       │
       ▼
DS1: verification_tokens
    ├─ token_hash (PK)
    ├─ user_id (FK)
    ├─ expires_at
    └─ created_at
```

### 1.1.3 Create User Profile

| Operation | SQL Query | Transaction |
|-----------|-----------|-------------|
| Create user | `INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES (...)` | Single row |
| Create audit | `INSERT INTO audit_logs (tenant_id, user_id, action, ...) VALUES (...)` | Same tx |
| Update tenant | `UPDATE tenants SET user_count = user_count + 1` | Same tx |

---

## Detailed Process: 1.2 User Authentication Subsystem

### 1.2.1 Verify Credentials

```
Client D1 ──> System

    ┌────────────────────────────────────────────────────────┐
    │  Process 1.2: Verify Credentials                       │
    │  ┌──────────────────────────────────────────────────┐  │
    │  │ 1. Receive email/password                       │  │
    │  │ 2. Query DS1: SELECT * FROM users              │  │
    │  │    WHERE email = :email AND status = 'active'   │  │
    │  │ 3. Compare bcrypt(password, stored_hash)       │  │
    │  │    Cost factor: 12                               │  │
    │  │ 4. Query DS1: SELECT * FROM tenants            │  │
    │  │    WHERE id = user.tenant_id                    │  │
    │  │ 5. Verify tenant.status = 'active'              │  │
    │  └──────────────────────┬────────────────────────┘  │
    │                         │                              │
    │                         ▼                              │
    │               Invalid ┌──────────────────┐ Valid       │
    │              ────────►│ Return 401       │───────────►│
    │                       └──────────────────┘            │
    └────────────────────────────────────────────────────────┘
```

### 1.2.2 Generate Session Token

```go
func GenerateToken(user *User, tenant *Tenant) (string, error) {
    claims := jwt.MapClaims{
        "sub":       user.ID.String(),
        "tenant_id": user.TenantID.String(),
        "role":      user.Role,
        "exp":       time.Now().Add(24 * time.Hour).Unix(),
        "iat":       time.Now().Unix(),
        "perms":     getUserPermissions(user.ID),
    }

    token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
    return token.SignedString([]byte(os.Getenv("JWT_SECRET")))
}
```

### 1.2.3 Set User Context

| Step | Action | Session Variable | Value Source |
|------|--------|------------------|--------------|
| 1 | Parse JWT claims | `app.tenant_id` | user.tenant_id |
| 2 | - | `app.user_id` | user.id |
| 3 | - | `app.user_role` | user.role |
| 4 | - | `app.permissions` | computed from role |
| 5 | Initialize audit context | - | - |

---

## Detailed Process: 1.3 Session Management

### 1.3.1 Validate Token

```
Request Middleware:
  │
  ├─ Extract Authorization header
  ├─ Parse Bearer token
  ├─ Verify signature with JWT_SECRET
  ├─ Validate exp claim
  ├─ Check app.tenant_id exists in DS1
  └─ Set SQL session: SET LOCAL app.tenant_id = 'uuid'
```

### 1.3.2 Refresh Session

| Condition | Action | New Expiry |
|-----------|--------|------------|
| Last activity < 30 min | Extend token | Now + 24h |
| Last activity ≥ 30 min | Force re-auth | - |

### 1.3.3 Terminate Session

```
Logout Flow:
Client D2 ──> System

1. Blacklist token in Redis: SET "blt:{jti}" "1" EX 86400
2. Clear DS4: DEL "sess:{session_id}"
3. Return D2: "Logged out successfully"
```

---

## Detailed Process: 2.1 Journal Entry Processing

### 2.1.1 Validate Entry

| Validation Rule | SQL Check | Error Code |
|-----------------|-----------|------------|
| Balanced entry | Σ Debits = Σ Credits | 400 |
| Positive amounts | amount > 0 | 400 |
| Valid accounts | account_id EXISTS | 404 |
| Open period | period.status = 'open' | 403 |
| State transition | current_state allowed | 403 |

### 2.1.2 Check Account Balance

```sql
-- Pre-check available balance for credit entries
SELECT balance FROM accounts
WHERE id = :account_id AND tenant_id = :tenant_id
FOR UPDATE;

-- Validate sufficient funds if required
```

### 2.1.3 Create Line Items

```
JournalEntry (state: draft)
 ├── LineItem 1
 │    ├─ account_id (Debit)
 │    ├─ amount
 │    └─ debit_credit = 'debit'
 ├── LineItem 2
 │    ├─ account_id (Credit)
 │    ├─ amount
 │    └─ debit_credit = 'credit'
 └── total_debits = total_credits
```

### 2.1.4 Update Account Balances

| Account Type | Debit Effect | Credit Effect |
|--------------|--------------|---------------|
| Asset | +Balance | -Balance |
| Liability | -Balance | +Balance |
| Equity | -Balance | +Balance |
| Income | -Balance | +Balance |
| Expense | +Balance | -Balance |

---

## Detailed Process: 2.2 Invoice Management

### 2.2.1 Create Invoice

```
Client D3 ──> System

    ┌────────────────────────────────────────────────────────┐
    │  Process 2.2: Invoice Creation                       │
    │  ┌──────────────────────────────────────────────────┐  │
    │  │ 1. Validate invoice data                        │  │
    │  │ 2. Query DS1: Customer details                  │  │
    │  │ 3. Calculate:                                    │  │
    │  │    subtotal = Σ(line_items)                    │  │
    │  │    tax = subtotal * 0.15 (SL VAT rate)         │  │
    │  │    total = subtotal + tax                      │  │
    │  │ 4. Create invoice in DS3: invoices table        │  │
    │  │ 5. Create line items in DS3: invoice_line_items │  │
    │  │ 6. Create journal: Sales/Purchase entry         │  │
    │  │    in DS2: journal_entries                     │  │
    │  │ 7. Update account balances in DS2: accounts      │  │
    │  └──────────────────────┬────────────────────────┘  │
    │                         │                              │
    │                         ▼                              │
    │                    Update D4 return data               │
    └────────────────────────────────────────────────────────┘
```

### 2.2.2 Apply Payments

| Payment Type | Debit Account | Credit Account | Journal Effect |
|--------------|-----------------|----------------|----------------|
| Customer Payment | Bank/Cash | Accounts Receivable | Decrease AR, Increase Bank |
| Supplier Payment | Accounts Payable | Bank/Cash | Decrease AP, Decrease Bank |
| Expense Payment | Expense | Bank/Cash | Increase Expense, Decrease Bank |

### 2.2.3 Update Invoice Status

```
Status Transition Matrix:

Current Status  │ Amount Paid  │ Action   │ New Status
────────────────┼──────────────┼──────────┼────────────
draft           │ -            │ Send     │ sent
sent            │ < total      │ Partial  │ partial
sent            │ = total      │ Full Pay │ paid
partial         │ < total      │ Partial  │ partial
partial         │ = total      │ Full Pay │ paid
sent/partial    │ = total      │ Full Pay │ paid
(any)           │ -            │ Cancel   │ cancelled
```

---

## Detailed Process: 2.4 Financial Reporting Pipeline

### 2.4.1 Generate Trial Balance

```sql
SELECT
    a.account_code,
    a.name AS account_name,
    a.type AS account_type,
    COALESCE(SUM(
        CASE WHEN l.debit_credit = 'debit' THEN l.amount
             ELSE -l.amount
        END
    ), 0) AS net_balance
FROM accounts a
LEFT JOIN journal_line_items l ON l.account_id = a.id
LEFT JOIN journal_entries j ON j.id = l.journal_entry_id
    AND j.tenant_id = :tenant_id
    AND j.state = 'posted'
WHERE a.tenant_id = :tenant_id
GROUP BY a.id, a.account_code, a.name, a.type
HAVING ABS(COALESCE(SUM(
    CASE WHEN l.debit_credit = 'debit' THEN l.amount
         ELSE -l.amount
    END), 0)) > 0.01
ORDER BY a.account_code;
```

### 2.4.2 Generate Income Statement

```sql
WITH period_accounts AS (
    SELECT
        a.type,
        SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE 0 END) AS debits,
        SUM(CASE WHEN l.debit_credit = 'credit' THEN l.amount ELSE 0 END) AS credits
    FROM journal_entries j
    JOIN journal_line_items l ON l.journal_entry_id = j.id
    JOIN accounts a ON a.id = l.account_id
    WHERE j.tenant_id = :tenant_id
      AND j.state = 'posted'
      AND j.date BETWEEN :start_date AND :end_date
    GROUP BY a.type
)
SELECT
    (SELECT credits FROM period_accounts WHERE type = 'income') AS revenue,
    (SELECT debits FROM period_accounts WHERE type = 'expense' AND account_code LIKE '5-%') AS expenses,
    revenue - expenses AS net_income;
```

### 2.4.3 Generate Balance Sheet

```sql
SELECT
    a.account_code,
    a.name,
    a.type,
    CASE
        WHEN a.type IN ('asset', 'expense')
        THEN COALESCE(SUM(
            CASE WHEN l.debit_credit = 'debit' THEN l.amount
                 ELSE -l.amount
            END
        ), 0)
        ELSE COALESCE(SUM(
            CASE WHEN l.debit_credit = 'credit' THEN l.amount
                 ELSE -l.amount
            END
        ), 0)
    END AS balance
FROM accounts a
LEFT JOIN journal_line_items l ON l.account_id = a.id
LEFT JOIN journal_entries j ON j.id = l.journal_entry_id
    AND j.tenant_id = :tenant_id
    AND j.state = 'posted'
    AND (j.approved_at <= :as_of_date OR j.state = 'posted')
WHERE a.tenant_id = :tenant_id
GROUP BY a.id, a.account_code, a.name, a.type
ORDER BY a.account_code;
```

---

## Detailed Process: 2.5 Period Closing

### 2.5.1 Close Period

```
Period Close Flow:

1. Validate no open entries in period
2. Create closing journal entries:
   ├─ Reverse income accounts to equity
   ├─ Reverse expense accounts to income summary
   └─ Update retained earnings
3. Update period status to 'closed'
4. Lock all entries in period
```

### 2.5.2 Generate Journals

```sql
-- Close Income
INSERT INTO journal_entries (...)
SELECT 'Close Income', 'Equity'
FROM accounts WHERE type = 'income';

-- Close Expenses
INSERT INTO journal_entries (...)
SELECT 'Close Expenses', 'Income Summary'
FROM accounts WHERE type = 'expense';

-- Close to Retained Earnings
INSERT INTO journal_entries (...)
SELECT 'Year End Close', 'Retained Earnings';
```

### 2.5.3 Lock Period

| Before Close | After Close |
|--------------|-------------|
| state != 'posted' | state = 'posted' (locked) |
| Can edit entries | Cannot modify entries |
| Can change dates | Dates locked |

---

## Detailed Process: 3.1 Customer Management

### 3.1.1 Create Customer

```
Client D9 ──> System

    ┌────────────────────────────────────────────────────────┐
    │  Process 3.1: Customer Creation                     │
    │  ┌──────────────────────────────────────────────────┐  │
    │  │ 1. Validate credit limit > 0                  │  │
    │  │ 2. Check unique constraint: tenant_id + code   │  │
    │  │ 3. Insert into DS3: customers table            │  │
    │  │ 4. Create audit entry                          │  │
    │  │ 5. Update customer count in tenant metadata    │  │
    │  └──────────────────────┬────────────────────────┘  │
    └──────────────────────────┴──────────────────────────┘
```

### 3.1.2 Update Details

| Field | Validation | RLS Check |
|-------|------------|-----------|
| name | Required | Tenant match |
| email | Valid format | Tenant match |
| phone | Valid format | Tenant match |
| address | Valid JSON | Tenant match |
| credit_limit | ≥ 0 | Tenant match |

### 3.1.3 Track Credits

```sql
-- View outstanding balances
SELECT
    c.name,
    c.code,
    COALESCE(SUM(i.total_amount), 0) AS total_issued,
    COALESCE(SUM(i.paid_amount), 0) AS total_paid,
    COALESCE(SUM(i.total_amount - i.paid_amount), 0) AS outstanding
FROM customers c
LEFT JOIN invoices i ON i.customer_id = c.id
    AND i.tenant_id = :tenant_id
    AND i.status IN ('sent', 'partial', 'paid')
WHERE c.tenant_id = :tenant_id
GROUP BY c.id, c.name, c.code;
```

---

## Detailed Process: 3.4 Analytics Pipeline

### 3.4.1 Aggregate Data

```
Analytics Flow:

1. Query materialized views:
   ├─ tenant_account_balances
   ├─ daily_account_balances
   └─ monthly_financial_summary
2. Apply time filters
3. Group by dimensions
4. Calculate KPIs

KPIs Calculated:
- Cash Flow: Net bank transactions
- Receivables: Outstanding invoices
- Payables: Pending supplier invoices
- Profit: Revenue - Expenses
```

### 3.4.2 Generate Visualizations

| Chart Type | Data Source | Refresh Rate |
|------------|-------------|--------------|
| Cash Flow | transactions | Real-time |
| Aging Report | invoices (by due_date) | Daily |
| P&L | journal_line_items | Daily |
| Balance Sheet | accounts + journal_entries | Daily |

### 3.4.3 Distribute Reports

```
Report Distribution Flow:

1. Generate report PDF/CSV
2. Store in S3-compatible storage
3. Generate sharing token
4. Send email with link
5. Track delivery status
```

---

## Detailed Data Flow Matrix

| Data Flow | From Process | To Process | Data Store | Format |
|-----------|--------------|------------|------------|--------|
| D3.1 | Client | 1.1 | DS1 | JSON (email, password) |
| D3.2 | 1.1 | DS1 | - | SQL INSERT |
| D11 | Client | 1.2 | DS1 | JSON (credentials) |
| D12 | 1.2 | DS1 | - | SQL SELECT |
| D13 | 1.2 | Client | - | JWT Token |
| D14 | Client | 2.1 | DS2 | JSON (journal entry) |
| D15 | 2.1 | DS2 | - | SQL INSERT/UPDATE |
| D16 | 2.1 | 2.2 | - | - |
| D17 | Client | 2.2 | DS3 | JSON (invoice) |
| D18 | 2.2 | DS2 | - | SQL (journal) |
| D19 | System | 2.4 | - | JSON (report data) |
| D20 | 2.5 | DS2 | - | SQL (closing entries) |
| D21 | Client | 3.1 | DS3 | JSON (customer) |
| D22 | System | 3.4 | - | JSON (metrics) |

---

## Data Store Details

### DS1: User & Tenant Database

| Table | Records | Access Pattern | Security |
|-------|---------|----------------|----------|
| users | Grows with users | Read/write, indexed by tenant_id | RLS enforced |
| tenants | Grows with businesses | Read/write, indexed by parent_id | RLS enforced |
| verification_tokens | Ephemeral | Write, read, delete | TTL-based cleanup |
| audit_logs | Grows slowly | Write-only | Tenant-scoped |

### DS2: Accounting Database

| Table | Records | Access Pattern | Security |
|-------|---------|----------------|----------|
| journal_entries | Grows with activity | Read/write, indexed by date/state | RLS enforced |
| journal_line_items | Grows with entries | Read/write, indexed by entry_id | RLS enforced |
| accounts | ~10-50 per tenant | Read/write/update balance | RLS enforced |
| transactions | Grows with activity | Read/write | RLS enforced |
| periods | Few per tenant | Read/write | Tenant-scoped |

### DS3: Business Database

| Table | Records | Access Pattern | Security |
|-------|---------|----------------|----------|
| customers | Grows with customers | Read/write/search | RLS enforced |
| suppliers | Grows with suppliers | Read/write | RLS enforced |
| invoices | Grows with activity | Read/write, indexed by status | RLS enforced |
| invoice_line_items | Grows with items | Read/write | RLS enforced |
| payments | Grows with activity | Read/write | RLS enforced |

---

## Security Data Flows

### Authentication Flow Detail

```
Client D1 ──────────────────────────────────────────────────────────────────┐
                                                                             │
         ┌─────────────────────────────────────────────────────────────────┴─┐
         │  Process 1.2: Verification                                        │
         │  ┌───────────────────────────────────────────────────────────────┐  │
         │  │ 1. Validate email format                                       │  │
         │  │ 2. Query DS1: users WHERE email = 'input'                     │  │
         │  │ 3. Compare bcrypt hash (cost 12)                               │  │
         │  │ 4. Query DS1: tenants WHERE id = user.tenant_id               │  │
         │  │ 5. Verify tenant.status = 'active'                             │  │
         │  │ 6. Generate JWT with tenant_id, user_id, role claims          │  │
         │  │ 7. Return token to client                                      │  │
         │  └───────────────────────────────────────────────────────────────┘  │
         └─────────────────────────────────────────────────────────────────────┘
                                                                             │
Client D13 ── JWT Token ── Client uses token for all subsequent requests   │
```

### Tenant Isolation Flow

```
Every request includes JWT claims:
┌─────────────────────────────────────────────────────────────────────┐
│  JWT Claims:                                                       │
│  {                                                              │
│    "tenant_id": "uuid",                                         │
│    "user_id": "uuid",                                           │
│    "role": "accountant",                                        │
│    "exp": 1234567890                                            │
│  }                                                              │
└─────────────────────────────────────────────────────────────────────┘
                          │
                          ▼
Application middleware:
SET app.tenant_id = 'uuid'
SET app.user_id = 'uuid'
SET app.user_role = 'accountant'
                          │
                          ▼
PostgreSQL RLS Policies:
USING (tenant_id = current_setting('app.tenant_id')::UUID)
WITH CHECK (tenant_id = current_setting('app.tenant_id')::UUID)
```

---

## Performance Optimizations at Level 2

### Caching Strategy

| Cache Type | Location | TTL | Data |
|------------|----------|-----|------|
| Session | Redis | 24h | JWT validation, user context |
| Dashboard | Redis | 5m | Metrics, balances |
| Reports | In-memory | On-demand | Aggregated data |
| Chart of Accounts | Redis | 1h | Account lists |

### Database Connection Strategy

```
Application Layer:
  ┌─────────────────────────────────────────────────┐
  │  Connection Pool (pgxpool)                      │
  │  ───────────────────────────────────────────────│
  │  MinConns: 5                                    │
  │  MaxConns: 50                                   │
  │  MaxConnLifeTime: 1h                            │
  │  MaxConnIdleTime: 30m                           │
  │  HealthCheckPeriod: 1m                          │
  └────────────────────┬────────────────────────────┘
                       │
                       ▼
PgBouncer Layer:
  ┌─────────────────────────────────────────────────┐
  │  Pool Mode: Transaction                         │
  │  Pool Size: 50                                  │
  │  Reserve Pool: 10                               │
  └────────────────────┬────────────────────────────┘
                       │
                       ▼
PostgreSQL:
  ┌─────────────────────────────────────────────────┐
  │  Shared Buffers: 256MB                          │
  │  Work Mem: 64MB                                   │
  │  Maintenance Work Mem: 1GB                        │
  │  Effective Cache Size: 4GB                        │
  └─────────────────────────────────────────────────┘
```

---

## Error Handling Flows

### Authentication Error Flow

```
                    ┌─────────────────────────┐
                    │  Process 1.2: Validate    │
                    │  Credentials            │
                    └───────────┬─────────────┘
                               │
                               ▼
                    ┌─────────────────────────┐
                    │  Invalid credentials?   │
                    └───────────┬─────────────┘
                               │ Yes
                               ▼
                    ┌─────────────────────────┐
                    │  Return 401 Unauthorized│
                    └───────────┬─────────────┘
                               │
                               ▼
                    ┌─────────────────────────┐
                    │  Log to audit_logs      │
                    └─────────────────────────┘
```

### Journal Entry Error Flow

```
                    ┌─────────────────────────┐
                    │  Process 2.1: Validate  │
                    │  Journal Entry         │
                    └───────────┬─────────────┘
                               │
                               ▼
                    ┌─────────────────────────┐
                    │  Balance check: OK?   │
                    └───────────┬─────────────┘
                               │ No         │ Yes
                               ▼            ▼
               ┌─────────────────┐  ┌─────────────────┐
               │  Return 400   │  │  Proceed to     │
               │  "Unbalanced"│  │  posting        │
               └─────────────────┘  └─────────────────┘
```

---

## References

- Level 0 DFD: `dfd-level0.md`
- Level 1 DFD: `dfd-level1.md`
- Data Dictionary: `../data-models.md`
- System Architecture: `../system-architecture.md`
- Database Schema: `../Database-architecture.md`
- Accounting Engine: `../accounting-engine.md`
- Security Policies: `../database-architecture.md#row-level-security