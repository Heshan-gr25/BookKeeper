# Book-Keeper: Golden Path

## Overview

The Golden Path documents the primary user journeys through Book-Keeper, representing the "happy path" for each role. These workflows follow the established patterns: bcrypt password hashing (zero plaintext exposure), immutable ledger (append-only with reversing entries), multi-tenant isolation (`tenant_id` + RLS), and double-entry validation (Σ Dr = Σ Cr).

Each golden path is designed for the **primary user role** and assumes proper authentication and authorization has been completed.

---

## 1. Product Owner: Firm Onboarding & Management

### Path: Product Owner Creates Firm → Sets Up Structure → Monitors Operations

| Step | Action | Technical Pattern |
|------|--------|-------------------|
| 1 | Access login page → enter credentials | JWT auth; bcrypt-verified password; no plaintext exposure |
| 2 | Create new firm via backoffice interface | `tenant_id` auto-injected; RLS enforced on all queries |
| 3 | Create initial firm admin user | Username (email) provided; password hashed with bcrypt (cost factor 12) before storage; invitation email sent with secure password setup link |
| 4 | Invite business creators | Firm admin dashboard shows "Create Business" CTA |
| 5 | Monitor system users | Dashboard displays online/offline/deactivated users; all user data tenant-isolated |
| 6 | Set up subscription | Manual payment recording; receipt upload; branch-level billing |

**Golden Path Output:** Firm created; admin user invited; dashboard accessible; subscription tracking active.

---

## 2. Firm Administrator: Branch & Business Setup

### Path: Firm Admin Creates Business → Creates Branch → Invites Users

| Step | Action | Technical Pattern |
|------|--------|-------------------|
| 1 | Login → firm dashboard (JWT validated) | Session: access token 15 min; refresh token 30 days with rotation |
| 2 | Create new business | Business code generated or specified; `tenant_id` assigned; system health validation |
| 3 | Create new branch under business | Branch code auto-generated; 4 accounting books initialized: Cash, Sales, Petty Cash, Bank |
| 4 | Create branch users | Username (email) provided; system sends invitation; password reset flow via OTP/email (bcrypt never exposed) |
| 5 | Assign roles to users | RBAC middleware enforces role-based API permissions; tenant_id filters all queries |
| 6 | Configure branch settings | Dashboard customization; notification preferences; reporting periods |

**Golden Path Output:** Business created; branch initialized with 4 accounting books; users invited; role permissions active.

---

## 3: Branch Admin: Daily Accounting Operations (Primary Workflow)

### Path: Branch Admin → Record Transactions → Post Journal → Generate Reports

| Step | Action | Technical Pattern |
|------|--------|-------------------|
| 1 | Login → branch dashboard | RBAC enforcement; user role determines available widgets |
| 2 | Record cash receipt | Cash Book: debit Cash, credit Customer Receivable; system validates Σ Dr = Σ Cr before persistence |
| 3 | Record cash payment | Cash Book: debit Expense, credit Cash; validation: equal debits/credits |
| 4 | Record sales transaction | Sales Journal: debit Receivable, credit Sales; automatic invoice generation optional |
| 5 | Create invoice (if not auto-generated) | Invoice: configurable numbering per branch; PDF generation; download to `Downloads/bookkeeper` folder |
| 6 | Post journal entry | State machine: Draft → Pending Approval → Approved → Posted; only Posted entries affect GL balances |
| 7 | Verify balanced entry | System invariant: Σ Dr = Σ Cr confirmed at persistence layer; CHECK constraint as final guard |
| 8 | Generate daily reports | Trial Balance, P&L, Balance Sheet; PDF/CSV export; report scope: branch-level only |
| 9 | Bank reconciliation | Upload CSV bank statement; match transactions; record unmatched items |
| 10 | Petty cash verification | Record allocations, expenses, replenishments; physical count verification |

**Golden Path Output:** Transactions recorded and validated; journal posted; reports generated; bank reconciliation complete; cash position verified.

---

## 4: Accountant: Journal Entry & Approval Workflow

### Path: Accountant → Create Draft → Approve → Post

| Step | Action | Technical Pattern |
|------|--------|-------------------|
| 1 | Login → branch dashboard (Accountant role) | RBAC: accountant has create/edit + approve permissions; no post permission |
| 2 | Create journal entry (Draft state) | Line items with debit/credit amounts; system enforces Σ Dr = Σ Cr at model layer |
| 3 | Review entry | View entry details; add description/notes if needed |
| 4 | Approve entry | Change state: Draft → Pending Approval → Approved; audit log entry created (user ID, timestamp, diff) |
| 5 | Post entry | Change state: Approved → Posted; GL balances updated automatically; immutable from this point |
| 6 | Reject entry (if needed) | Draft entries can be edited/deleted without audit trail; Pending Approval can be sent back |

**Golden Path Output:** Journal entry approved and posted; audit trail recorded; GL balances updated; entry immutable.

---

## 5: Cashier: Cash Operations Workflow

### Path: Cashier → Record Cash Receipts & Payments → Verify Balances

| Step | Action | Technical Pattern |
|------|--------|-------------------|
| 1 | Login → branch dashboard (Cashier role) | RBAC: cashier restricted to Cash Book only; other accounting books disabled |
| 2 | Record cash receipt | Cash Book: debit Cash, credit Customer Receivable or appropriate account |
| 3 | Record cash payment | Cash Book: debit Expense or appropriate account, credit Cash |
| 4 | View cash balances | Dashboard shows current cash balance; daily summary; opening/closing displayed |
| 5 | Record bank deposit | Cash Book: debit Bank Account, credit Cash; transfer between books recorded |
| 6 | View petty cash (read-only) | Petty Cash Book visible but no edit permissions for cashier role |

**Golden Path Output:** Cash transactions recorded; balances verified; bank deposit tracked; petty cash visible for awareness.

---

## 6: Salesperson: Sales & Invoicing Workflow

### Path: Salesperson → Create Invoice → Record Payment → View Reports

| Step | Action | Technical Pattern |
|------|--------|-------------------|
| 1 | Login → branch dashboard (Salesperson role) | RBAC: salesperson restricted to Sales Journal and Invoice operations |
| 2 | Create credit invoice | Invoice: credit terms configurable; discount fields; tax config (rates in config, not calculation) |
| 3 | Record customer payment | Payment tracking: full or partial; status updates: Draft → Unpaid → Partially Paid → Paid → Cancelled |
| 4 | View outstanding invoices | Dashboard widget: overdue invoices, pending payments; customer statement generation |
| 5 | Create sales return (if needed) | Credit note generation; inventory/debtor adjustment (if applicable) |
| 6 | Generate sales reports | Sales Journal reports: daily, weekly, monthly; customer-wise summaries |
| 7 | Export invoice PDF | Download to `Downloads/bookkeeper` folder; print directly from browser |

**Golden Path Output:** Invoices created and sent; payments tracked; sales reports generated; invoices exported/printed.

---

## 7: Viewer: Read-Only Overview Workflow

### Path: Viewer → View Reports → Monitor Financial Health

| Step | Action | Technical Pattern |
|------|--------|-------------------|
| 1 | Login → branch dashboard (Viewer role) | RBAC: view-only permissions; no create/edit/delete CTA displayed |
| 2 | View financial reports | Trial Balance, P&L, Balance Sheet displayed; read-only |
| 3 | Check account balances | Cash, bank, petty cash balances shown; no interaction |
| 4 | View customer/supplier statements | Read-only view with transaction history |
| 5 | Export report data | PDF/CSV download available (user can save locally) |
| 6 | View audit trail | Audit log entries visible for transparency (own actions only or firm-wide depending on config) |

**Golden Path Output:** User has complete financial visibility; can download data; no risk of accidental modifications.

---

## 8: Cross-Role Golden Path — Month-End Close

### Path: All Roles → Month-End Procedures

| Step | Action | Technical Pattern |
|------|--------|-------------------|
| 1 | Verify all transactions posted | Ensure no Draft or Pending Approval entries remain; only Posted entries affect GL |
| 2 | Run bank reconciliation | All branch bank statements matched and reconciled |
| 3 | Verify cash counts | Physical cash count matches Cash Book closing balances |
| 4 | Review petty cash | Petty Cash Book reconciled; replenishments recorded if needed |
| 5 | Generate month-end reports | P&L, Balance Sheet, Cash Flow for the period; firm-level consolidation |
| 6 | Archive if needed | Period closing; no new entries to closed period (period locking) |
| 7 | Prepare next period | Reset temporary counters; new period opens; balances carried forward |

**Golden Path Output:** Month-end close complete; reports generated; next period ready; audit trail intact for all actions.

---

## Golden Path Design Principles

### 1. **Security by Default**
- No plaintext password exposure at any step
- bcrypt hashing (cost factor 12) for all credentials
- OTP/email reset only; never display stored credentials
- RLS + tenant_id on every query

### 2. **State Machine Discipline**
- Journal entries follow: Draft → Pending Approval → Approved → Posted
- Only Posted entries affect GL balances
- Corrections via reversing entries; no UPDATE/DELETE on posted

### 3. **Double-Entry Validation**
- Σ Dr = Σ Cr enforced at application model layer
- Database CHECK constraint as final guard
- Unbalanced payloads rejected immediately with clear error

### 4. **Multi-Tenant Isolation**
- `tenant_id` discriminator on all tables
- RLS policies enforced at database level
- API middleware auto-injects tenant filters
- No cross-tenant data leaks possible

### 5. **Append-Only Ledger**
- Posted entries truly immutable
- Audit trail: user ID, IP, timestamp, full JSON diffs
- Cryptographic hash chain for integrity verification

### 6. **Role-Based Simplicity**
- Each role has clearly defined scope
- Least privilege principle applied
- No role has global write access across tenants
- Permissions enforced at both API and database layers

### 7. **User-Centric Flow**
- Golden paths assume proper onboarding completed first
- Role-appropriate CTA displayed (no irrelevant options)
- Clear error messages when actions not permitted
- Help text and tooltips for guidance

---

## Success Metrics for Golden Paths

- **Completion Rate:** ≥ 95% of users complete their primary workflow without abandoning
- **Error Rate:** ≤ 2% of workflow attempts result in validation errors (mostly user input issues)
- **Time-to-Value:** New branch admin can complete first transaction within 10 minutes of login
- **Security Incidents:** Zero plaintext password exposures; zero cross-tenant data leaks
- **Report Accuracy:** 100% of generated reports match underlying transaction data