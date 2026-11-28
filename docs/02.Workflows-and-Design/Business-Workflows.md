# Book-Keeper: Business Workflows

## Overview

This document defines the end-to-end business workflows for Book-Keeper, mapping operational processes across the multi-tenant hierarchy (Product Owner → Firm → Business → Branch). Each workflow follows the established patterns: double-entry validation (Σ Dr = Σ Cr), immutable ledger (append-only with reversing entries), multi-tenant isolation (tenant_id + RLS), and secure authentication (bcrypt hashing, zero plaintext exposure).

---

## 1. Firm Onboarding Workflow

### 1.1 Product Owner Creates New Firm

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Product Owner | Navigates to signup → enters firm details (name, LKR currency) | System creates firm with unique identifier; generates secure admin credentials |
| 2 | System | Hashes admin password with bcrypt (cost factor 12); stores only hash | Plaintext password never persisted; zero visibility guarantee |
| 3 | System | Sends invitation email to provided email address | Contains secure link for admin setup; OTP-validated flow |
| 4 | Product Owner | Clicks link → sets initial password (bcrypt-hashed on client) | Session established; JWT access/refresh tokens issued |
| 5 | System | Creates default `tenant_id = 'firm-root'`; enables RLS | All subsequent queries filtered by tenant_id; multi-tenant isolation active |

**Business Outcome:** Firm operational with secure onboarding; product owner can now create businesses.

---

### 1.2 Product Owner Creates First Business

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Product Owner | Accesses backoffice → "Create Business" | RBAC check: product owner role verified |
| 2 | Product Owner | Enters business name, code, address | System validates business code uniqueness; assigns `tenant_id` |
| 3 | System | Creates business record with `type = 'business'`; links to firm `tenant_id` | Hierarchy enforced: business belongs to firm; RLS active |
| 4 | System | Updates firm dashboard → shows new business in list | Real-time hierarchy view; no cross-firm data leakage |

**Business Outcome:** Business created under firm; product owner can now create branches under this business.

---

## 2. Firm Administration Workflow

### 2.1 Firm Admin Creates Business & Branches

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Firm Admin | Logs in → firm dashboard (JWT validated) | RBAC: firm admin role confirmed; tenant scope = firm |
| 2 | Firm Admin | Clicks "Create Business" | Business form appears; code auto-generated or manual |
| 3 | Firm Admin | Enters business details → saves | Business created with `tenant_id`; appears in firm's business list |
| 4 | Firm Admin | Clicks "Create Branch" under new business | Branch form appears; 4 accounting books auto-initialized: Cash, Sales, Petty Cash, Bank |
| 5 | Firm Admin | Enters branch name, code → saves | Branch record created; `tenant_id` assigned; hierarchy: firm → business → branch |
| 6 | System | Sends branch invitation email to specified users | Invitation contains secure setup link; password reset flow via OTP/email |
| 7 | Firm Admin | Views dashboard → sees business + branch hierarchy | Real-time view; filtered by tenant_id; no cross-firm visibility |

**Business Outcome:** Business and branch created; users invited; accounting structure active; dashboard reflects hierarchy.

---

### 2.2 Firm Admin Manages Subscriptions

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Firm Admin | Navigates to "Subscription" tab → views branch subscriptions | List of all branches with subscription status |
| 2 | Firm Admin | Selects branch → enters manual payment details + uploads receipt | System records payment; marks subscription as paid for specific period |
| 3 | System | Updates branch status → active subscription | Interface unblurs; full access restored |
| 4 | Firm Admin | Views expiration notifications | 5-minute recurring overlay if expired; read-only mode if expired |
| 5 | Firm Admin | Clicks "Reactivate Access" (if expired) | Subscription status changed; access restored with audit log entry |

**Business Outcome:** Branch subscriptions managed manually; payments recorded; access controlled per expiration policy.

---

## 3. Branch Accounting Workflow

### 3.1 Daily: Record Cash Receipts & Payments

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Branch Admin/Accountant/Cashier | Logs in → branch dashboard (role-appropriate view) | RBAC: permissions enforced per role; tenant_id filtered |
| 2 | User | Clicks "Record Cash Receipt" | Cash Book form appears: debit Cash, credit Customer Receivable or account |
| 3 | User | Enters amount, date, description, selects customer (if applicable) | System validates: Σ Dr = Σ Cr before persistence; CHECK constraint as guard |
| 4 | System | Saves journal entry → Draft state | Entry created; audit log: user ID, timestamp, before/after JSON diff |
| 5 | User | Reviews entry → clicks "Post" | State machine: Draft → Pending Approval → Approved → Posted |
| 6 | (Accountant) | Approves entry → changes to Approved | Audit log entry: approver ID, timestamp |
| 7 | (Admin) | Posts entry → changes to Posted | GL balances updated automatically; entry immutable from this point |
| 8 | System | Dashboard reflects updated cash balance | Real-time balance display; daily summary generated |

**Business Outcome:** Cash transaction recorded and validated; balances updated; audit trail maintained.

---

### 3.2 Daily: Record Sales & Invoice Creation

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Salesperson/Branch Admin | Logs in → branch dashboard | RBAC: salesperson restricted to Sales Journal + invoices |
| 2 | User | Clicks "Create Invoice" | Invoice form: configurable numbering per branch; cash or credit terms |
| 3 | User | Enters customer, items, quantities, amounts, discount (if any) | System calculates totals; tax rates in config (not calculation) |
| 4 | System | Generates invoice → Draft status | Invoice created; linked to Sales Journal |
| 5 | User | Reviews invoice → sends to customer | Email delivery optional; PDF generation; download to `Downloads/bookkeeper` folder |
| 6 | Customer | Pays invoice (partial or full) | Payment recorded → invoice status updates: Unpaid → Partially Paid → Paid |
| 7 | System | Auto-updates Receivable account in Sales Journal | Double-entry: debit Cash/Bank, credit Receivable; Σ Dr = Σ Cr validated |
| 8 | User | Generates sales reports | Trial Balance, P&L updates; customer-wise summaries; PDF/CSV export |

**Business Outcome:** Sales recorded; invoices generated and tracked; payments received; reports updated.

---

### 3.3 Daily: Bank Reconciliation

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Branch Admin/Accountant | Logs in → navigates to "Bank Reconciliation" | RBAC: accountant/branch admin have reconciliation permission |
| 2 | User | Uploads bank statement CSV | System parses transactions; matches to existing entries |
| 3 | System | Auto-matches: exact amounts + dates → marks reconciled | Unmatched transactions listed for review |
| 4 | User | Reviews unmatched items → categorizes | Options: new entry, transfer, adjustment, or hold for review |
| 5 | User | Clicks "Reconcile" → system records adjustments | General Ledger updated; audit log entries created |
| 6 | System | Updates bank book balances | Real-time reflection; reconciliation status displayed |
| 7 | User | Exports reconciliation report | PDF/CSV download; audit trail intact |

**Business Outcome:** Bank statement reconciled; GL balances accurate; discrepancies identified and resolved; audit log complete.

---

### 3.4 Daily: Petty Cash Management

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Branch Admin/Accountant | Logs in → navigates to "Petty Cash" | RBAC: branch admin/accountant have petty cash permissions |
| 2 | User | Records petty cash allocation | System creates entry: debit Expense/Cr Petty Cash Fund |
| 3 | User | Records daily petty cash expense | System validates: amount ≤ remaining balance; categories selectable |
| 4 | User | Attaches receipt (optional) | File stored in S3-compatible storage; linked to journal entry |
| 5 | User | Records petty cash replenishment | System: debit Expense, credit Cash; balance updated |
| 6 | User | Views remaining balance | Dashboard widget shows current petty cash balance |
| 7 | User | Generates petty cash statement | PDF/CSV export; audit log of all allocations and expenditures |

**Business Outcome:** Petty cash tracked; allocations and expenditures recorded; physical verification supported; statements generated.

---

## 4. User Management Workflow

### 4.1 Firm Admin Creates Branch User

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Firm Admin | Logs in → "User Management" tab | RBAC: firm admin role confirmed |
| 2 | Firm Admin | Clicks "Add Branch User" | Form appears: username (email), role selection, branch assignment |
| 3 | Firm Admin | Enters username, selects role (Accountant, Cashier, Salesperson, Viewer) | System validates role-branch compatibility |
| 4 | System | Generates secure invitation email to username | Password **not** included; bcrypt hash never created at this step |
| 5 | System | Sends invitation → contains secure setup link | User clicks link → sets password (bcrypt-hashed on client) |
| 6 | User | Sets password → system verifies (compare against stored hash) | Session established; JWT tokens issued |
| 7 | Firm Admin | Views user list → sees new user with status | Online/offline/deactivated indicators; tenant_id visible |

**Business Outcome:** Branch user created; password never visible to admin; secure setup flow completed.

---

### 4.2 User Requests Password Reset

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | User (any role) | Clicks "Forgot Password" on login screen | Form: enters registered email address |
| 2 | System | Validates email exists for firm/branch tenant | No enumeration possible (constant-time validation) |
| 3 | System | Sends OTP to registered email | OTP valid for 24 hours; single-use only |
| 4 | User | Receives OTP → enters on password reset page | System validates OTP → allows new password setup |
| 5 | User | Sets new password → hashed with bcrypt (cost factor 12) | System stores only hash; plaintext never persisted |
| 6 | User | Can now login with new credentials | Session established; all previous sessions invalidated |
| 7 | System | Logs password reset event | Audit trail: user ID, timestamp, IP address; security monitoring |

**Business Outcome:** Secure password reset completed; no plaintext exposure; audit trail maintained.

---

### 4.3 Product Owner Deactivates/Reactivates User

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Product Owner | Logs in → "User Management" | RBAC: product owner unrestricted access |
| 2 | Product Owner | Selects user → clicks "Deactivate" | System: user status changed to deactivated; audit log entry |
| 3 | System | Immediate effect: user cannot login; active sessions terminated | Dashboard reflects status change: offline indicator |
| 4 | Product Owner | Later clicks "Reactivate" | User status restored; can login again; all historical data preserved |
| 5 | System | Audit log: who deactivated/reactivated, when, reason (if provided) | Compliance trail maintained |

**Business Outcome:** User access controlled; deactivation immediate; reactivation preserves history; audit trail complete.

---

## 5. Reporting Workflow

### 5.1 Branch generates Daily Financial Summary

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Branch Admin/Accountant | Navigates to "Reports" → selects "Daily Summary" | RBAC: role has report view permission |
| 2 | System | Aggregates today's transactions from all 4 accounting books | Cash Book, Sales Journal, Petty Cash Book, Bank Book |
| 3 | System | Validates: Σ Dr = Σ Cr for all posted entries | Unbalanced entries flagged with error (should not occur per validation) |
| 4 | System | Generates report: cash balance, sales total, expenses, bank balance | Real-time data; no stale state |
| 5 | User | Views on-screen → exports to PDF/CSV | Download to `Downloads/bookkeeper` folder if saved |
| 6 | User | Reviews report → identifies discrepancies | Cash shortages, outstanding receivables, bank reconciliation needs |

**Business Outcome:** Daily financial overview available; exports enable external review; discrepancies identified early.

---

### 5.2 Firm generates Consolidated Monthly Reports

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Product Owner/Firm Admin | Navigates to "Firm Reports" → selects month + report type | RBAC: firm admin/product owner have consolidated report permission |
| 2 | System | Aggregates data from ALL businesses + branches under firm | Multi-tenant query with tenant_id filtering; RLS enforced |
| 3 | System | Generates: Trial Balance, P&L, Balance Sheet, Cash Flow Statement | Firm-level consolidation; inter-branch due-to/due-from accounts |
| 4 | System | Supports custom date ranges → month-to-date, quarter-to-date | Flexible reporting periods |
| 5 | User | Views → exports to PDF/CSV | Large file handling; progress indicator for firm-wide data |
| 5 | User | Shares with stakeholders/tax advisors | PDF professional format; print-ready |

**Business Outcome:** Firm-level financial visibility; consolidated insights; compliance-ready reports.

---

### 5.3 Branch generates Customer/Supplier Statements

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Branch Admin/Accountant | Navigates to "Customers" or "Suppliers" | RBAC: appropriate role permission |
| 2 | User | Selects customer/supplier → clicks "Generate Statement" | System aggregates all transactions for selected entity |
| 3 | System | Formats statement: opening balance, transactions, payments, closing balance | Transaction history with dates, descriptions, amounts |
| 4 | User | Reviews statement → downloads PDF/CSV | Statement ready for customer/supplier communication |
| 5 | User | Sends to entity → tracks payments received | Statement sends trigger; payment tracking upon receipt |

**Business Outcome:** Entity statements generated; payment tracking; professional communication enabled.

---

## 6. Month-End Close Workflow

### 6.1 Pre-Close Checklist

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Branch Admin | Verifies all transactions posted | No Draft or Pending Approval entries remaining; only Posted entries |
| 2 | Branch Admin | Runs bank reconciliation for the month | All bank statements matched; unmatched items resolved |
| 3 | Branch Admin | Verifies cash counts | Physical cash count matches Cash Book closing balance |
| 4 | Branch Admin | Reviews petty cash | All allocations recorded; replenishments complete; balance verified |
| 5 | Branch Admin | Exports month-end reports | P&L, Balance Sheet, Cash Flow downloaded; archived |
| 6 | Product Owner | Reviews firm-level consolidation | Inter-branch transfers accounted; due-to/due-from balances |

**Business Outcome:** Month-end close prepared; reports archived; next period ready.

### 6.2 Period Close & New Period Open

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | System | Applies period locking → new period cannot post to closed period | Attempts to create entries in closed period rejected with clear error |
| 2 | System | Carries forward opening balances → new period starts with prior closing balances | GL balances carried forward; no data loss |
| 3 | Product Owner | Opens new period → dashboard reflects new period | New period CTA displayed; historical data preserved for reporting |
| 4 | All users | Can now create entries in new period | State machine resets: new Draft entries allowed |

**Business Outcome:** Clean period close; historical data preserved; new period starts without anomalies.

---

## 7. Audit & Compliance Workflow

### 7.1 Audit Trail Review

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Product Owner/Firm Admin/Accountant | Navigates to "Audit Log" | RBAC: appropriate role has audit log viewing permission |
| 2 | User | Filters by: date range, user, action type, tenant | Granular filtering; no cross-tenant data leakage |
| 3 | System | Displays entries: user ID, action, timestamp, IP address, JSON diff | Complete trail of all system actions |
| 4 | User | Exports audit log → PDF/CSV for compliance | Export includes all filtered entries; cryptographic hash verification available |
| 5 | User | Searches for specific action → e.g., "password reset", "journal posted" | Quick identification of security or operational events |

**Business Outcome:** Complete audit trail; compliance readiness; operational transparency.

### 7.2 Compliance Report Generation

| Step | Actor | Action | System Response |
|------|-------|--------|-----------------|
| 1 | Product Owner | Navigates to "Compliance" → selects report type | Report types: 7-year retention, double-entry validation, RLS enforcement |
| 2 | System | Generates report with: validation checks, audit summaries, data retention status | Automated checks against business rules |
| 3 | System | Validates: Σ Dr = Σ Cr for all posted entries; RLS on all tables; bcrypt usage | Compliance flags if any rule violated |
| 4 | User | Exports compliance certificate | PDF suitable for auditors/regulators; includes timestamps and hashes |
| 3 | User | Shares with external auditors | Professional format; trust evidence for Sri Lankan business compliance |

**Business Outcome:** Compliance-ready documentation; audit evidence; regulatory readiness.

---

## Business Workflow Design Principles

### 1. **Hierarchy-Enforced Flows**
- All workflows respect the Product Owner → Firm → Business → Branch hierarchy
- tenant_id discriminator auto-injected at every API call
- RLS policies enforced at database level as defense in depth
- No cross-tenant data visibility possible

### 2. **State Machine Discipline**
- Journal entries follow: Draft → Pending Approval → Approved → Posted
- Only Posted entries affect GL balances
- Corrections via reversing entries; no UPDATE/DELETE on posted
- Period locking prevents back-dating to closed periods

### 3. **Double-Entry Validation**
- Σ Dr = Σ Cr enforced at application model layer
- Database CHECK constraint as final guard
- Unbalanced payloads rejected immediately with clear error messages
- Invariants maintained throughout all workflows

### 4. **Security-by-Default**
- bcrypt password hashing (cost factor 12) for all credentials
- Zero plaintext password exposure in any UI or API response
- OTP/email reset flow only; never display stored credentials
- Session management with JWT (short-lived access, refresh rotation)

### 5. **Multi-Tenant Isolation**
- `tenant_id` on all tables; RLS policies active
- API middleware auto-injects tenant filters
- Product Owner/Firm/Branch data physically/logically segregated
- Hierarchy enforcement at every step

### 6. **Append-Only Ledger**
- Posted journal entries truly immutable
- Audit trail: user ID, IP, timestamp, full JSON diffs
- Cryptographic hash chain for integrity verification
- Corrections recorded as new entries (reversing/adjusting)

### 7. **Role-Appropriate CTA**
- Each role sees only relevant CTA and options
- No irrelevant actions displayed based on permissions
- Clear error messages when action not permitted for role
- Help text and tooltips for guidance within scope

### 8. **User-Centric Design**
- Golden paths assume proper onboarding completed first
- Role-appropriate workflows without complexity overflow
- Clear success/failure states at each step
- Export/download where users need physical copies

---

## Success Metrics for Business Workflows

- **Workflow Completion Rate:** ≥ 95% of users complete their primary business workflow without abandoning
- **Validation Error Rate:** ≤ 2% of workflow attempts result in Σ Dr ≠ Σ Cr errors (mostly user input issues)
- **Security Incidents:** Zero plaintext password exposures; zero cross-tenant data leaks; zero unauthorized modifications
- **Report Accuracy:** 100% of generated reports match underlying transaction data (validated via audit trail)
- **Time-to-First-Transaction:** New branch admin can record first transaction within 10 minutes of login
- **Month-End Close Time:** ≤ 2 hours from "start close" to reports exported for firms with ≤ 10 branches
- **User Onboarding Time:** New user complete password setup and first action within 5 minutes of invitation receipt