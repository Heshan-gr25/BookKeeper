# Book-Keeper: UI/UX Design

## Overview

This document defines the user interface and user experience design for Book-Keeper, synthesizing best practices from QuickBooks Online, Zoho Books, and TallyPrime into a clean, simple, and powerful interface.

---

## Design Philosophy

### Core Principles

**1. Purpose-Driven Simplicity**
- Every element serves a clear business purpose
- No decorative ornamentation
- Information density balanced with whitespace
- Sri Lankan Rupee (LKR) as primary currency display

**2. Immediate Value Delivery**
- New users can record their first transaction within 3 clicks
- Dashboard widgets show actionable data, not just numbers
- Common workflows optimized for 1-2 minutes completion

**3. Role-Intelligent Interface**
- Each role sees only relevant CTAs and data
- No cognitive overload from irrelevant options
- Progressive disclosure for advanced features

---

## UI Structure

### 1. Navigation Architecture

```
┌─────────────────────────────────────────────────────────┐
│  Header: Brand + User Menu (Avatar, Settings, Logout)  │
├─────────────────────────────────────────────────────────┤
│  SIDE NAV (Vertical, Collapsible to Icons)              │
│  ├─ Dashboard                                           │
│  ├─ Accounting                                          │
│  │  ├─ Journal Entries                                  │
│  │  ├─ Chart of Accounts                                │
│  │  └─ Bank Reconciliation                              │
│  ├─ Sales                                               │
│  │  ├─ Invoices                                         │
│  │  ├─ Customers                                        │
│  │  └─ Sales Returns                                    │
│  ├─ Expenses                                            │
│  │  ├─ Bills                                            │
│  │  ├─ Suppliers                                        │
│  │  └─ Petty Cash                                       │
│  ├─ Reports                                             │
│  │  ├─ Trial Balance                                    │
│  │  ├─ Profit & Loss                                    │
│  │  ├─ Balance Sheet                                    │
│  │  └─ Cash Flow                                        │
│  ├─ Settings                                            │
│  │  ├─ Tax Settings                                     │
│  │  ├─ Users                                            │
│  │  └─ Branch Settings                                  │
│  └─ Help                                                  │
└─────────────────────────────────────────────────────────┘
```

### 2. Main Content Area Patterns

#### A. Dashboard Layout (Role-Adaptive)
Inspired by QuickBooks dashboard simplicity:

```
┌─────────────────────────────────────────────────────────┐
│  QUICK ACTIONS (Max 3, primary actions)                 │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐       │
│  │ Record Sale │ │ Record Pay  │ │ New Invoice │       │
│  └─────────────┘ └─────────────┘ └─────────────┘       │
├─────────────────────────────────────────────────────────┤
│  KEY METRICS (4 cards, large readable numbers)       │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌──────────┐│
│  │Cash Balance│ │Outstanding│ │To Be Paid│ │Overdue  ││
│  │  LKR 125K  │ │Invoices   │ │Invoices  │ │Invoices ││
│  └───────────┘ └───────────┘ └───────────┘ └──────────┘│
├─────────────────────────────────────────────────────────┤
│  RECENT ACTIVITY (Chronological, scannable)            │
│  • Inv-001 generated for ABC Corp                        │
│  • Payment received from XYZ Ltd                         │
│  • Bank reconciled - Branch 01                           │
└─────────────────────────────────────────────────────────┘
```

#### B. Data Entry Forms (Minimalist Pattern)
From Zoho Books clean form design:

```
┌─────────────────────────────────────────────────────────┐
│  STEP 1 of 1: Record Transaction                        │
│  ──────────────────────────────────────────────────────│
│  Date: [2026-11-28    ]  ⏰ (Today auto-filled)         │
│                                                         │
│  Account: [Cash ▼]                                       │
│                                                         │
│  ┌─────────────────────────────────────────────────────┐│
│  │ Amount: [12,000.00]  LKR                           ││
│  │  Debit: Cash      12,000.00                         ││
│  │  Credit: Sales    LKR                               ││
│  │                                      Σ Dr = Σ Cr ✓   ││
│  └─────────────────────────────────────────────────────┘│
│                                                         │
│  Description: [Customer payment for invoice INV-001   ]│
│                                                         │
│  [ Save Draft ] [ Post Transaction ]                     │
└─────────────────────────────────────────────────────────┘
```

#### C. List/DataTable Pattern
From all three applications, optimized for accounting data:

```
┌─────────────────────────────────────────────────────────┐
│  Filter: [All Transactions ▼]  Date: [2026-11-01..28]  │
├─────┬───────────┬────────────┬──────────┬───────────────┤
│  ✓  │ Date      │ Description│ Debit    │ Credit        │
├─────┼───────────┼────────────┼──────────┼───────────────┤
│     │ 2026-11-28│ Sale ABC   │        │ LKR 12,000.00 │
│  ✓  │ 2026-11-27│ Bank Dep   │ LKR 50K│               │
├─────┴───────────┴────────────┴──────────┴───────────────┤
│  Showing 25 of 142 transactions                           │
│  [ Export PDF ] [ Export CSV ] [ Next → ]                 │
└─────────────────────────────────────────────────────────┘
```

---

## Role-Specific UI Patterns

### 1. Product Owner Dashboard

**Key Elements:**
- System-wide user status (online/offline/deactivated)
- Firm activation status overview
- Subscription expiration alerts
- System health monitor
- Global search across all tenants

**Primary CTAs:**
- Create New Firm
- View Active Firms
- System Alerts

### 2. Firm Admin Dashboard

**Key Elements:**
- Business hierarchy tree view
- Branch status indicators (active/subscribed/expired)
- Firm-level financial summary
- User management overview
- Subscription tracking

**Primary CTAs:**
- Create Business
- Create Branch
- Manage Subscriptions

### 3. Branch Admin Dashboard

**Key Elements:**
- Cash, Bank, and Petty Cash balances (large, readable)
- Daily sales summary
- Outstanding invoices count
- Recent transactions feed

**Primary CTAs:**
- Record Cash Transaction
- Create Invoice
- Generate Report

### 4. Accountant Interface

**Key Elements:**
- Journal entry queue (Draft, Pending Approval)
- Account list with balances
- Transaction categorization
- Audit trail access

**Primary CTAs:**
- Create Journal Entry
- Approve Entry
- Reconcile Bank

### 5. Cashier Interface

**Key Elements:**
- Cash book focus (sales, receipts, payments)
- Daily cash closing status
- Cash-only balances and assigned transactions
- Bank book and petty-cash navigation hidden unless explicitly granted

**Primary CTAs:**
- Record Cash Sale
- Record Receipt
- Record Payment

### 6. Salesperson Interface

**Key Elements:**
- Customer invoice list
- Outstanding amounts
- Sales history chart
- Invoice creation form

**Primary CTAs:**
- Create New Invoice
- Record Payment
- View Customer Statements

### 7. Viewer Interface

**Key Elements:**
- Read-only reports dashboard
- Account balance summary
- Transaction history viewer
- Export options only

**Primary CTAs:**
- Export Report
- View Details

### 8. Sign-In and Role-Aware Workspace

- The sign-in screen uses email and password fields, a clear password-reset path, and a concise tenant-security explanation.
- After successful authentication, the server-provided role determines the workspace, navigation, data scope, and available actions.
- Product Owner and Firm Administrator users land on platform- or firm-level dashboards. Branch roles land on branch-scoped dashboards.
- Cashier navigation stays focused on the Cash Book and daily close. Salesperson navigation focuses on invoices, customers, and sales. Viewer workspaces omit write actions.
- A production user must not be able to grant themselves a role from the sign-in screen. Workspace switching is limited to roles and branches authorized for that account.
- The frontend prototype may offer a role-preview picker for design review only. Its sign-in fields remain disabled until authentication is connected, and switching preview roles does not grant real access.
- Never prefill credentials, display stored passwords, or submit credentials from an unconnected preview form.

---

## Visual Design System

### Color Palette (Adapted for Sri Lankan Markets)

```
Primary:   #07865E (Leaf Green)        - Primary actions and active navigation
Primary dark: #056B4B                  - Hover and emphasized actions
Primary soft: #E9F6EF                  - Selected navigation and soft highlights
Secondary: #34443A (Forest Charcoal)   - Headings and labels
Success:   #16835D                     - Posted, completed, matched
Warning:   #A87936                     - Pending approval and review
Error:     #B86158                     - Errors, overdue items, alerts

Background: #F5F8F6 (Soft neutral)
Card:      #FFFFFF
Border:    #E8EEEA
```

The MVP uses a light, low-noise workspace with green reserved for primary actions,
active navigation, and positive financial states. Status colors remain semantic;
green should not be the only way status is communicated.

### Typography

```
Font: Inter (system font stack fallback)
- Headings: 600 weight, line-height 1.2
- Body: 400 weight, line-height 1.5
- Labels: 500 weight, line-height 1.4
- Numbers: 500 weight, tabular figures
```

### Spacing Scale

```
xs: 4px    (label to field)
sm: 8px    (section padding)
md: 16px   (card padding)
lg: 24px   (section spacing)
xl: 32px   (page spacing)
```

---

## Form Interaction Patterns

### 1. Single-Column Layout (Mobile-First)

```
┌──────────────────────────────────┐
│  Transaction Date                │
│  [2026-11-28    ] ⏰            │
│                                  │
│  Account                         │
│  [Cash ▼]                        │
│                                  │
│  Amount                            │
│  [12,000.00]                      │
│                                  │
│  Description                     │
│  [Customer payment for invoice ]│
│                                  │
│  [ Save Draft ] [ Post ]         │
└──────────────────────────────────┘
```

### 2. Inline Validation

```
Amount: [12,000.00]
         ───────────────
         "Amount must be positive"
         ✗ Error icon
```

### 3. Debit/Credit Auto-Balance (from Golden Path)

```
┌──────────────────────────────────┐
│  Amount: [12,000.00] LKR         │
│                                  │
│  Debit:    [Cash]      12,000.00│
│  Credit:   [Sales]               │
│                                  │
│  Σ Dr = Σ Cr     ✓ Balanced     │
└──────────────────────────────────┘
```

---

## Data Display Patterns

### 1. Currency Display

- Primary: `LKR 125,000.00` (thousands separator comma)
- Negative: `LKR -125,000.00` or `(LKR 125,000.00)` for credits
- Zero: `LKR 0.00`

### 2. Date Display

- Format: `YYYY-MM-DD` (sortable, unambiguous for Sri Lankan users)
- Relative: "Today", "Yesterday", "2 days ago"

### 3. Status Indicators

```
Posted  → Green badge      ✓ Completed
Approved→ Blue badge      > Ready for posting
Pending → Amber badge     ! Awaiting approval
Draft   → Gray badge      ○ Unfinalized
Cancelled → Red badge     ✕ Void
```

---

## Workflow Visualization

### Journal Entry State Machine (Visual)

```
┌─────────────────────────────────────────────┐
│  Journal Entry Lifecycle                    │
│                                              │
│  [Draft] ─→ [Pending Approval] ─→ [Approved] ─→ [Posted]
│     ↓                                          ↑       │
│  Edit/Delete                                  │       │
│  (mutable)                                   │       │
│                                         Reverse│       │
│                                         (correct.)│       │
└─────────────────────────────────────────────┘
```

### Month-End Close Flow (Visual)

```
┌─────────────────────────────────────────────┐
│  Month-End Close Wizard                     │
│  ┌─────────────────────────────────────────┐│
│  │  Step 1: Verify Posted Entries          ││
│  │  Step 2: Bank Reconciliation            ││
│  │  Step 3: Cash Count                     ││
│  │  Step 4: Petty Cash Reconciliation      ││
│  │  Step 5: Generate Reports               ││
│  │  Step 6: Close Period                   ││
│  └─────────────────────────────────────────┘│
└─────────────────────────────────────────────┘
```

---

## Mobile-First Responsive Design

### Breakpoints

- Mobile: < 768px (single column, hamburger menu)
- Tablet: 768px - 1024px (dual column, persistent side nav)
- Desktop: > 1024px (three column, expanded navigation)

### Mobile Patterns

```
┌─────────────────────────┐
│  ☰  Dashboard    ▼      │  ← Hamburger + User Menu
├─────────────────────────┤
│  Quick Actions Row      │
│  [ Sale ] [ Pay ] [ Inv ]│
│                         │
│  Balance Cards         │
│  ┌─────────┐ ┌─────────┐│
│  │ Cash    │ │ Bank    ││
│  │ LKR 125K│ │ LKR 200K││
│  └─────────┘ └─────────┘│
│                         │
│  Recent Transactions    │
│  • Sale - 2026-11-28    │
│  • Payment - 2026-11-27  │
└─────────────────────────┘
```

---

## Accessibility Standards

### WCAG 2.1 AA Compliance

- **Color Contrast:** Minimum 4.5:1 for text
- **Keyboard Navigation:** Full tab order, skip links
- **Screen Reader:** ARIA labels, semantic HTML
- **Focus Indicators:** Clear visible focus rings

### Keyboard Shortcuts (Power User)

```
G + D    → Dashboard
G + A    → Chart of Accounts
G + J    → Journal Entries
G + I    → Invoices
G + R    → Reports
Shift + ? → Help shortcuts
```

---

## Integration with Existing Design Patterns

### From QuickBooks
- Clean minimal dashboard widgets
- Date picker with "Today" quick select
- Color-coded status badges

### From Zoho Books
- Left-hand vertical navigation
- Card-based data grouping
- Inline editing in tables

### From TallyPrime
- State machine visualization for journal entries
- Batch transaction recording mindset
- Clear Debit/Credit distinction

---

## Success Metrics for UI/UX

| Metric | Target | Measurement |
|--------|--------|-------------|
| Task Completion Rate | ≥ 95% | Users complete primary workflow without confusion |
| Time to First Transaction | ≤ 3 minutes | From login to recording first transaction |
| Error Rate | ≤ 2% | Validation errors from invalid input |
| Dashboard Load Time | ≤ 1 second | Time from click to dashboard render |
| Mobile Task Completion | ≥ 90% | Mobile users can complete key tasks |
| Accessibility Score | AA+ | WCAG 2.1 compliance checker |

---

## Frontend MVP Preview Coverage

The current frontend prototype provides role-aware screens and local preview interactions for the accounting books, journal approval and correction flows, invoices and payments, customer and supplier records, CSV imports, bank reconciliation, petty cash, daily closing, month-end close, organization and user management, subscriptions, audit history, and financial reports. Search, table filters, sorting, CSV export, and browser print are available against sample data.

These interactions are not production accounting functionality. Sign-in remains disabled; data is held only in browser memory; file attachments are not uploaded; journal transitions do not update a ledger; and role-based navigation is not a security boundary. Production authentication, authorization, tenant isolation, validation, audit persistence, and accounting calculations must be implemented and enforced by the API.

The report catalogue includes the 15 report types proposed in Project Scope §3.12. Decisions-Made Q22 says the MVP has 12 reports without naming them, so the final report count and approved list still need product confirmation. For cashier access, this interface follows the stricter Cashier role definition: cash-book and daily-summary access only, with no Bank Book or Petty Cash Book navigation.

---

## Next Steps

1. Connect the role-aware screens to authenticated API responses and server-enforced RBAC.
2. Replace preview data with tenant-scoped API data and accounting calculations.
3. Confirm the MVP report list and resolve remaining scope conflicts before backend implementation.
4. Add integration and end-to-end coverage for the approved role workflows.
5. Prepare for English, Sinhala, and Tamil localization.