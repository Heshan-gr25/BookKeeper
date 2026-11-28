# Book-Keeper: Development Plan

## 1. Project Overview

Book-Keeper is a multi-tenant SaaS accounting platform targeting Sri Lankan businesses, built with:
- **Frontend:** Next.js (React)
- **Backend:** Go (Golang)
- **Database:** PostgreSQL (modular monolith, shared multi-tenant)
- **Deployment:** Docker + VPS

---

## 2. MVP Scope Definition

### MVP Requirements (Must ship)
1. **Authentication & Authorization**
   - Secure login with hashed passwords
   - Role-based access control
   - Session management

2. **Firm → Business → Branch Hierarchy**
   - Product Owner interface
   - Firm/business/branch creation/deactivation
   - User assignment to branches
   - Firm admin dashboard

3. **Core Accounting Engine**
   - Four accounting books: Cash, Sales, Petty Cash, Bank
   - Chart of Accounts (predefined + user-created)
   - Double-entry validation
   - Transaction reversals
   - Audit trail

4. **Invoice Management**
   - PDF generation & download
   - Cash & credit invoices
   - Configurable numbering per branch
   - Payment tracking (partial support)

5. **Financial Reporting**
   - Trial Balance, P&L, Balance Sheet, Cash Flow
   - Reports at branch and firm level
   - PDF/CSV export

6. **Subscription System**
   - Branch-level billing
   - Read-only access on expiry
   - Manual payment verification

### Out of Scope (Post-MVP)
- Inventory management
- Tax compliance (rates in config, not calculation)
- Direct bank integrations
- Mobile apps

---

## 3. Architecture Layers

```
┌─────────────────────────────────────────────┐
│  Frontend (Next.js)                        │
│  ├─ Branch Dashboard                     │
│  ├─ Transaction Forms                      │
│  ├─ Invoice Builder                        │
│  └─ Report Viewer                        │
├─────────────────────────────────────────────┤
│  Backend (Go)                              │
│  ├─ Auth Service                           │
│  ├─ Accounting Engine (Core)               │
│  ├─ Invoice Service                        │
│  ├─ Report Generator                       │
│  ├─ Subscription Service                   │
│  └─ Audit Log                              │
├─────────────────────────────────────────────┤
│  Database (PostgreSQL)                     │
│  ├─ tenant_id (multi-tenant discriminator) │
│  ├─ firm, business, branch tables          │
│  ├─ chart_of_accounts                      │
│  ├─ general_ledger                         │
│  ├─ accounting books (cash, sales, etc.)   │
│  └─ audit_events                           │
└─────────────────────────────────────────────┘
```

---

## 4. Development Phases

### Phase 1: Foundations (Sprint 1–2)
- [ ] Project scaffolding (Next.js + Go API)
- [ ] Docker setup
- [ ] PostgreSQL schema design
- [ ] User auth (bcrypt password storage)
- [ ] Tenant isolation patterns

### Phase 2: Core Accounting (Sprint 3–4)
- [ ] Chart of Accounts module
- [ ] Double-entry accounting engine
- [ ] Four accounting books
- [ ] Transaction creation API
- [ ] Validation: debits = credits

### Phase 3: Business Hierarchy (Sprint 5)
- [ ] Firm/Business/Branch models
- [ ] Firm admin interface
- [ ] Branch assignment
- [ ] Multi-level permissions

### Phase 4: Invoicing (Sprint 6)
- [ ] Invoice CRUD
- [ ] PDF generation (PDF-lib)
- [ ] Customer management
- [ ] Payment tracking

### Phase 5: Reporting (Sprint 7)
- [ ] Report templates
- [ ] Export (PDF/CSV)
- [ ] Consolidated firm-level reports

### Phase 6: Subscription & Security (Sprint 8)
- [ ] Subscription model
- [ ] Access restrictions
- [ ] Audit logging
- [ ] Security hardening

---

## 5. Database Schema High-Level Design

```sql
-- Core tenant structure
tenants (tenant_id, type, name, hierarchy_path)
  type = 'firm' | 'business' | 'branch'

users (user_id, tenant_id, role, email, ...)

-- Accounting
chart_of_accounts (account_id, tenant_id, code, name, type, is_user_defined)
general_ledger (ledger_id, tenant_id, account_id, debit, credit, balance, ...)

-- Books per branch
cash_books (entry_id, tenant_id, ref, date, description, debit, credit, ...)
sales_journal (entry_id, tenant_id, ...)
petty_cash (entry_id, tenant_id, ...)
bank_books (entry_id, tenant_id, ...)

-- Audit
audit_log (event_id, user_id, action, before_json, after_json, timestamp)
```

---

## 6. Key Technical Decisions

| Decision | Rationale |
|----------|-----------|
| Separate frontend/backend | Clear API contract, scalability |
| Modular monolith (not microservices) | Simpler initial delivery |
| bcrypt for passwords | Industry standard; no plaintext |
| tenant_id discriminator | Multi-tenant isolation in shared DB |
| PDF-lib for invoices | Pure JS, works in Node & browser |
| Go concurrency for reports | Parallel query execution |

---

## 7. Enterprise Accounting Patterns (from QuickBooks/Zoho/Tally Research)

### 7.1 Debit/Credit Validation
- **Pattern:** Aggregate Root with invariant validation
- Transaction Header + Line Items must satisfy $\sum Dr = \sum Cr$ before persistence
- Enforce at both application model layer AND database check constraints
- Reject unbalanced payloads immediately with clear error messages

### 7.2 Double-Entry Architecture
- **Never UPDATE or DELETE posted entries**
- Use Reversing Entries and Adjusting Entries for corrections
- Implement Append-Only Immutable Ledger Design

### 7.3 Chart of Accounts
- Use **Adjacency List + Closure Table** pattern for hierarchical aggregation
- Enable instant roll-up of sub-accounts without recursive CTEs
- Lock system accounts with immutable flags (`is_system = true`)
- Support 5 account types: Asset, Liability, Equity, Income, Expense

### 7.4 Inter-Book Synchronization
- **Event-Driven Sub-Ledger Architecture** for SaaS
- Event bus with `InvoiceApproved`, `PaymentReceived` events
- Idempotent ledger posting consumers for eventual consistency
- Each branch maintains independent book balances

### 7.5 Journal Entry Lifecycle FSM
```
Draft → Pending Approval → Approved → Posted
```
- GL balance calculations only for `Posted` state
- Unapproved transactions have zero financial impact
- Support partial approval workflows

### 7.6 Data Integrity
- ACID transactions with Serializable isolation
- Period Closing Locks (hard fiscal cutoff dates)
- Row-level locks to prevent race conditions
- TLP (Timestamp Ordering Protocol) for high concurrency

### 7.7 Multi-Tenant Isolation
- **Required tenant_id discriminator** on ALL tables
- Row-Level Security (RLS) in PostgreSQL
- Middleware query interceptors auto-inject tenant filters
- Prevent cross-tenant data leaks at ORM level

### 7.8 Security Pattern
- OAuth 2.0 with short-lived JWTs + refresh token rotation
- AES-256 encryption at application layer for sensitive columns
- RBAC with least-privilege scoping
- **Never expose plaintext passwords** (fix for S1 security concern)
- Audit logs with user ID, IP, timestamp, full JSON diffs

---

## 8. Security Checklist
- [ ] bcrypt/argon2 password hashing (no plaintext exposure)
- [ ] OAuth 2.0 with JWT access/refresh tokens
- [ ] Never expose plaintext passwords in any interface
- [ ] Password reset via secure OTP/email flow
- [ ] Role-based access enforcement (least privilege)
- [ ] Encrypt sensitive columns (bank details, tax IDs, PII)
- [ ] Tenant data isolation via RLS + tenant_id on all tables
- [ ] HTTPS enforced on all endpoints
- [ ] SQL injection prevention (parameterized queries)
- [ ] XSS protection (Next.js built-in)
- [ ] Rate limiting on auth endpoints
- [ ] Audit logs for all financial actions
- [ ] Immutable ledger - no UPDATE/DELETE on posted entries