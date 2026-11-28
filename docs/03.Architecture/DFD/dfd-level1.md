# Book-Keeper: Level 1 Data Flow Diagram (DFD)

## Overview

This document defines the Level 1 Data Flow Diagram (DFD) for Book-Keeper, decomposing the three main processes from Level 0 into their detailed sub-processes and activities.

---

## Process Decomposition

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                    LEVEL 1 DATA FLOW DIAGRAM                                          │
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
│   PROCESS 1: AUTH & USER MANAGEMENT                                                     │
│   ┌──────────────────────────────────────────────────────────────────────────────┐      │
│   │  1.1 User Registration          1.4 Role & Permission Management               │      │
│   │  ┌──────────────────────┐    ┌──────────────────────┐                     │      │
│   │  │ 1.1.1 Validate Email │    │ 1.4.1 Assign Roles │                     │      │
│   │  │ 1.1.2 Generate Token │    │ 1.4.2 Set Permissions │                    │      │
│   │  │ 1.1.3 Create Profile │    │ 1.4.3 Verify Access │                    │      │
│   │  └───────────┬───────────┘    └───────────┬──────────┘                     │      │
│   └──────────────┼────────────────────────────┼──────────────────────────────┘      │
│                  │                            │                                      │
│                  ▼                            ▼                                      │
│   ┌──────────────────────────────────────────────────────────────────────────────┐      │
│   │  1.2 User Authentication          1.5 Tenant Management                      │
│   │  ┌──────────────────────┐    ┌──────────────────────┐                     │      │
│   │  │ 1.2.1 Verify Credentials │ │ 1.5.1 Create Tenant │                     │      │
│   │  │ 1.2.2 Generate Session │ │ 1.5.2 Configure Tax │                      │      │
│   │  │ 1.2.3 Set User Context │ │ 1.5.3 Set Timezone  │                      │      │
│   │  └───────────┬───────────┘    └───────────┬──────────┘                     │      │
│   └──────────────┼────────────────────────────┼──────────────────────────────┘      │
│                  │                            │                                      │
│                  ▼                            ▼                                      │
│   ┌──────────────────────────────────────────────────────────────────────────────┐      │
│   │  1.3 Session Management             1.6 Password Management                  │
│   │  ┌──────────────────────┐    ┌──────────────────────┐                     │      │
│   │  │ 1.3.1 Validate Token │    │ 1.6.1 Hash Password │                     │      │
│   │  │ 1.3.2 Refresh Session│    │ 1.6.2 Update Hash  │                      │      │
│   │  │ 1.3.3 Terminate      │    │ 1.6.3 Verify Hash  │                      │      │
│   │  └──────────────────────┘    └──────────────────────┘                     │      │
│   └──────────────────────────────────────────────────────────────────────────────┘      │
│                                                                                         │
│   PROCESS 2: ACCOUNTING ENGINE                                                          │
│   ┌──────────────────────────────────────────────────────────────────────────────┐      │
│   │  2.1 Journal Processing          2.4 Financial Reporting                      │
│   │  ┌──────────────────────┐    ┌──────────────────────┐                     │      │
│   │  │ 2.1.1 Validate Entry │    │ 2.4.1 Generate Trial │                     │      │
│   │  │ 2.1.2 Check Balance  │    │ 2.4.2 Income Statement│                    │      │
│   │  │ 2.1.3 Create Line Items└────────────┼──────────────┘                     │      │
│   │  │ 2.1.4 Update Balances │    │ 2.4.3 Balance Sheet │                    │      │
│   │  └───────────┬───────────┘    └──────────────────────┘                     │      │
│   └──────────────┼────────────────────────────────────────────┼──────────────┘      │
│                  │                                            │                      │
│                  ▼                                            ▼                      │
│   ┌────────────────────────────────────────────────────────┐   │                  │
│   │  2.2 Invoice Management          2.5 Period Closing    │   │                  │
│   │  ┌──────────────────────┐    ┌──────────────────────┐    │   │                  │
│   │  │ 2.2.1 Create Invoice │    │ 2.5.1 Close Period   │    │   │                  │
│   │  │ 2.2.2 Apply Payments │    │ 2.5.2 Generate Journals│   │   │                  │
│   │  │ 2.2.3 Update Status  │    │ 2.5.3 Lock Period    │    │   │                  │
│   │  └───────────┬──────────┘    └───────────┬──────────┘    │   │                  │
│   └──────────────┼────────────────────────────┼───────────┘   │                  │
│                  │                              │               │                  │
│                  ▼                              ▼               │                  │
│   ┌────────────────────────────────────────────────────────┐      │                  │
│   │  2.3 Transaction Processing                           │      │                  │
│   │  ┌──────────────────────┐    ┌──────────────────────┐  │      │                  │
│   │  │ 2.3.1 Record Payment │    │ 2.3.2 Update Ledger  │  │      │                  │
│   │  │ 2.3.3 Reconcile      │    │ 2.3.4 Validate       │  │      │                  │
│   │  └──────────────────────┘    └──────────────────────┘  │      │                  │
│   └────────────────────────────────────────────────────────┘      │                  │
│                                                                                         │
│   PROCESS 3: BUSINESS OPERATIONS                                                          │
│   ┌──────────────────────────────────────────────────────────────────────────────┐      │
│   │  3.1 Customer Management             3.4 Reporting                        │
│   │  ┌──────────────────────┐    ┌──────────────────────┐                     │      │
│   │  │ 3.1.1 Create Customer│    │ 3.4.1 Aggregate Data │                     │      │
│   │  │ 3.1.2 Update Details │    │ 3.4.2 Visualize      │                      │      │
│   │  │ 3.1.3 Track Credits  │    │ 3.4.3 Distribute     │                      │      │
│   │  └──────────────────────┘    └──────────────────────┘                     │      │
│   └──────────────────────────────────────────────────────────────────────────────┘      │
│                                                                                         │
│   DATA STORES                                                                           │
│   ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐                      │
│   │ DS1: User &     │  │ DS2: Accounting │  │ DS3: Business   │                      │
│   │ Tenant DB       │  │ DB              │  │ DB              │                      │
│   └─────────────────┘  └─────────────────┘  └─────────────────┘                      │
└─────────────────────────────────────────────────────────────────────────────────────────┘

```

---

## Detailed Process Descriptions

### Process 1: AUTH & USER MANAGEMENT

#### 1.1 User Registration Subsystem
- **1.1.1 Validate Email**: Check email format, ensure not already registered
- **1.1.2 Generate Token**: Create verification token for email confirmation
- **1.1.3 Create Profile**: Initialize user profile with default settings

#### 1.2 User Authentication Subsystem
- **1.2.1 Verify Credentials**: Validate email and bcrypt-hashed password
- **1.2.2 Generate Session**: Create JWT token with tenant and role claims
- **1.2.3 Set User Context**: Configure session variables for RLS

#### 1.3 Session Management Subsystem
- **1.3.1 Validate Token**: Verify JWT signature and claims
- **1.3.2 Refresh Session**: Extend token validity
- **1.3.3 Terminate**: Invalidate session on logout

#### 1.4 Role & Permission Management Subsystem
- **1.4.1 Assign Roles**: Set user role (product_owner, branch_admin, accountant, etc.)
- **1.4.2 Set Permissions**: Configure granular permissions via ACL
- **1.4.3 Verify Access**: Check permission for requested operation

#### 1.5 Tenant Management Subsystem
- **1.5.1 Create Tenant**: Initialize tenant with unique domain
- **1.5.2 Configure Tax**: Set Sri Lanka tax rates and regulations
- **1.5.3 Set Timezone/Currency**: Configure tenant-specific settings

#### 1.6 Password Management Subsystem
- **1.6.1 Hash Password**: bcrypt hash with cost factor 12
- **1.6.2 Update Hash**: Re-hash on password change
- **1.6.3 Verify Hash**: Compare provided password against stored hash

---

### Process 2: ACCOUNTING ENGINE

#### 2.1 Journal Processing Subsystem
- **2.1.1 Validate Entry**: Check required fields, date validity
- **2.1.2 Check Balance**: Verify Σ Debits = Σ Credits
- **2.1.3 Create Line Items**: Generate debit/credit pairs
- **2.1.4 Update Balances**: Recalculate account balances

#### 2.2 Invoice Management Subsystem
- **2.2.1 Create Invoice**: Generate invoice with line items and calculations
- **2.2.2 Apply Payments**: Record payment applications to invoices
- **2.2.3 Update Status**: Transition invoice status (draft, sent, paid, partial)

#### 2.3 Transaction Processing Subsystem
- **2.3.1 Record Payment**: Log payment transaction
- **2.3.2 Update Ledger**: Sync ledger with transaction data
- **2.3.3 Reconcile**: Match transactions with bank statements

#### 2.4 Financial Reporting Subsystem
- **2.4.1 Generate Trial Balance**: Sum all account balances
- **2.4.2 Income Statement**: Revenue vs Expenses for period
- **2.4.3 Balance Sheet**: Assets = Liabilities + Equity

#### 2.5 Period Closing Subsystem
- **2.5.1 Close Period**: Transition to closed status, prevent further entries
- **2.5.2 Generate Journals**: Create closing/reversing entries
- **2.5.3 Lock Period**: Prevent date modifications

---

### Process 3: BUSINESS OPERATIONS

#### 3.1 Customer Management Subsystem
- **3.1.1 Create Customer**: Add customer with contact details
- **3.1.2 Update Details**: Modify customer information
- **3.1.3 Track Credits**: Manage credit limits and outstanding balances

#### 3.2 Supplier Management Subsystem
- **3.2.1 Create Supplier**: Register supplier information
- **3.2.2 Update Details**: Modify supplier data
- **3.2.3 Track Debts**: Monitor payables to suppliers

#### 3.3 Invoice Operations Subsystem
- **3.3.1 Generate Invoice**: Create invoice from order/cart
- **3.3.2 Send Invoice**: Email/SMS invoice to customer
- **3.3.3 Track Payments**: Monitor payment status

#### 3.4 Reporting Subsystem
- **3.4.1 Aggregate Data**: Collect metrics from data stores
- **3.4.2 Visualize**: Generate charts and graphs
- **3.4.3 Distribute**: Share reports via email or export

---

## Data Flow Matrix

| Data Flow | From Process | To Process | Data Store | Description |
|-----------|--------------|------------|------------|-------------|
| D1 | Client | 1.1 | DS1 | Registration data |
| D2 | 1.3 | Client | - | Auth tokens, session |
| D3 | Client | 1.1, 2.1, 2.2, 3.1 | DS1, DS2, DS3 | Transaction data |
| D4 | 2.1, 2.4, 2.5 | Client | - | Reports, confirmations |
| D5 | Client | 2.5 | DS2 | Export requests |
| D6 | Bank API | 2.3 | DS2 | Bank feed data |
| D7 | 2.4 | Tax Authority | - | Tax reports |
| D8 | Tax Authority | 1.5 | DS1 | Regulatory updates |
| D9 | Client | 3.4 | DS1, DS2, DS3 | Report requests |
| D10 | Bank API | Client | - | Reconciled data |

---

## Data Stores Detail

### DS1: User & Tenant Database

| Table | Records | Access Pattern | Security |
|-------|---------|----------------|----------|
| users | Grows with users | Read/write, indexed by tenant_id | RLS enforced |
| tenants | Grows with businesses | Read/write, indexed by parent_id | RLS enforced |
| system_settings | Few per tenant | Read/write | Tenant-scoped |

### DS2: Accounting Database

| Table | Records | Access Pattern | Security |
|-------|---------|----------------|----------|
| journal_entries | Grows with activity | Read/write, indexed by date/state | RLS enforced |
| journal_line_items | Grows with entries | Read/write, indexed by entry_id | RLS enforced |
| accounts | ~10-50 per tenant | Read/write/update balance | RLS enforced |
| transactions | Grows with activity | Read/write | RLS enforced |

### DS3: Business Database

| Table | Records | Access Pattern | Security |
|-------|---------|----------------|----------|
| customers | Grows with customers | Read/write/search | RLS enforced |
| suppliers | Grows with suppliers | Read/write | RLS enforced |
| invoices | Grows with activity | Read/write, indexed by status | RLS enforced |

---

## Security Data Flows

### Authentication Flow Detail

```
Client D1 ──────────────────────────────────────────────────────────────────┐
                                                                             │
         ┌─────────────────────────────────────────────────────────────────┴─┐
         │  Process 1.1-1.3: Authentication                                        │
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
Client D2 ── JWT Token ── Client uses token for all subsequent requests     │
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

## Performance Optimizations at Level 1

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
- Data Dictionary: `../data-models.md`
- System Architecture: `../system-architecture.md`
- Database Schema: `../Database-architecture.md`
- Next Level: `dfd-level2.md` (Specific process flows)