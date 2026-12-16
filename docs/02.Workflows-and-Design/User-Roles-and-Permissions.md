# Book-Keeper: User Roles and Permissions

## 1. Role Hierarchy and Scope

```
Product Owner
    ↓
Firm Administrator
    ↓
Branch Users (Admin, Accountant, Cashier, Salesperson, Viewer)
```

Each role operates within the multi-tenant hierarchy with data isolation enforced by `tenant_id` and PostgreSQL Row-Level Security (RLS).

## 2. Role Definitions

### 2.1 Product Owner (Super Admin)

**Scope:** Platform-wide, all tenants

**Capabilities:**
- Create, activate, deactivate firms
- Create firm admin users (username; hashed password not exposed)
- Monitor online/offline/deactivated users across all firms
- Unrestricted administrative access to the platform
- Access backoffice interface
- View aggregate system metrics
- Override access controls when necessary
- Manage subscription overrides
- Export system-wide reports

**Restrictions:**
- Cannot see plaintext passwords of any user (including firm admins)
- Cannot modify financial transactions in posted ledger entries

### 2.2 Firm Administrator

**Scope:** Single Firm → All Businesses → All Branches

**Capabilities:**
- Create and manage businesses under the firm
- Create branches under businesses
- Create branch user accounts (username only via invitation)
- View dashboards, reports, and analytics at business and branch level
- Assign users to multiple branches
- Generate business/ branch reports (PDF/CSV)
- Manual subscription payment recording
- Set subscription status for branches
- View and approve journal entries pending approval (if workflow enabled)
- Access audit logs for their firm
- Deactivate users within their firm

**Restrictions:**
- No access to other firms' data
- Cannot see or handle plaintext user credentials
- Cannot modify posted journal entries (immutable ledger pattern)

### 2.3 Branch Admin

**Scope:** Single Branch only

**Capabilities:**
- Full access to accounting operations within their branch
- Create, edit, delete journal entries (Draft, Pending Approval, Approved states)
- Post journal entries (change state to Posted - affects GL balances)
- Create and manage Chart of Accounts (extend predefined accounts)
- Create and manage customers and suppliers
- Create and manage invoices (cash, credit, returns)
- Record cash receipts and payments
- Record sales transactions
- Generate daily, weekly, monthly reports for their branch
- Export reports to PDF/CSV
- Manage petty cash operations
- Bank reconciliation (upload CSV, match transactions)
- Daily cash closing verification
- Approve subordinate journal entries (cannot self-approve own created or submitted entries)
- View audit trail for their branch

**Restrictions:**
- Data isolated to their branch only
- Cannot access other branches' data
- Cannot modify already Posted entries
- Cannot deactivate other users (user deactivation is restricted to Business Owner, Firm Admin, and Product Owner)

> **Note on Four-Tier Hierarchy (`Business Owner`):** This platform implements `business_owner` (rank 70, scoped to a Business and its child Branches) between `firm_admin` (rank 80) and `branch_admin` (rank 60). See `docs/dev-docs/four-tier-role-hierarchy.md` for full tier rules.

### 2.4 Accountant

**Scope:** Single Branch only

**Capabilities:**
- Create, edit journal entries (Draft, Pending Approval, Approved states)
- Approve journal entries (change to Approved)
- View and generate financial reports
- Cash book operations (receipts, payments)
- Bank reconciliation
- Customer/Sales journal operations
- Petty cash management
- Daily closing procedures
- Export reports
- View audit logs for their branch

**Restrictions:**
- Cannot post journal entries (only approve)
- Cannot modify Posted entries
- Cannot delete customers/suppliers with transactions
- No access to system settings

### 2.5 Cashier

**Scope:** Single Branch only, Cash Operations

**Capabilities:**
- Record cash receipts
- Record cash payments
- Record cash sales
- Record customer cash payments
- Record cash withdrawals and bank deposits
- Record transfers to Petty Cash
- View cash balances and daily summaries
- Print cash receipts
- View pending cash transactions

**Restrictions:**
- Cash Book only
- No access to Sales Journal, Bank Book, or Petty Cash Book
- Cannot create journal entries
- Cannot modify customer/supplier records
- No access to financial reports
- Cannot view bank operations

### 2.6 Salesperson

**Scope:** Single Branch only, Sales Operations

**Capabilities:**
- Create credit sales invoices
- Record customer payments (cash, credit)
- View outstanding customer invoices
- Create sales returns and credit notes
- View sales reports and customer statements
- Record sales transactions

**Restrictions:**
- No access to cash operations
- Cannot record bank transactions
- Cannot edit journal entries
- Cannot modify accounting books
- No access to Petty Cash operations

### 2.7 Viewer

**Scope:** Single Branch only, Read-Only Access

**Capabilities:**
- View financial reports
- View account balances
- View customer statements
- View supplier statements
- View invoice history
- View audit trail
- Export reports to PDF/CSV

**Restrictions:**
- No create, edit, or delete operations
- No transaction recording
- Cannot change settings
- Cannot approve anything

## 3. Permission Matrix

| Feature | Product Owner | Firm Admin | Branch Admin | Accountant | Cashier | Salesperson | Viewer |
|---------|---------------|------------|--------------|------------|---------|-------------|--------|
| **User Management** |
| Create users | ✓ | ✓ | ✓ | - | - | - | - |
| Deactivate users | ✓ | ✓ | ✓ | - | - | - | - |
| View users | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Reset passwords | ✓ | ✓ | ✓ | - | - | - | - |
| **Branch Management** |
| Create branches | ✓ | ✓ | - | - | - | - | - |
| View branches | ✓ | ✓ | - | - | - | - | - |
| **Business Management** |
| Create businesses | ✓ | ✓ | - | - | - | - | - |
| View businesses | ✓ | ✓ | - | - | - | - | - |
| **Accounting Books** |
| Cash Book | - | - | ✓ | ✓ | ✓ | - | ✓ |
| Sales Journal | - | - | ✓ | ✓ | - | ✓ | ✓ |
| Petty Cash Book | - | - | ✓ | ✓ | - | - | ✓ |
| Bank Book | - | - | ✓ | ✓ | - | - | ✓ |
| **Transactions** |
| Create journal | ✓ | ✓ | ✓ | ✓ | - | - | - |
| Edit journal (draft) | ✓ | ✓ | ✓ | ✓ | - | - | - |
| Approve journal | ✓ | ✓ | ✓ | ✓ (own) | - | - | - |
| Post journal | ✓ | ✓ | ✓ | - | - | - | - |
| View journal | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Delete journal | - | - | - | - | - | - | - |
| Modify posted entries | - | - | - | - | - | - | - |
| **Customers/Suppliers** |
| Create | ✓ | ✓ | ✓ | - | - | ✓ | - |
| Edit | ✓ | ✓ | ✓ | - | - | ✓ | - |
| Delete | ✓ | ✓ | ✓ | - | - | ✓ | - |
| View | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Invoices** |
| Create | ✓ | ✓ | ✓ | - | - | ✓ | - |
| Edit | ✓ | ✓ | ✓ | - | - | ✓ | - |
| Delete | ✓ | ✓ | ✓ | - | - | ✓ | - |
| Generate PDF | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Download | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Print | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Reports** |
| Trial Balance | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Profit & Loss | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Balance Sheet | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Cash Flow | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Daily Summaries | ✓ | ✓ | ✓ | ✓ | ✓ | - | ✓ |
| Export (PDF/CSV) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Subscriptions** |
| View status | ✓ | ✓ | - | - | - | - | - |
| Manual payment | ✓ | ✓ | - | - | - | - | - |
| **Audit** |
| Audit log | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **System** |
| Settings | ✓ | - | - | - | - | - | - |
| Backoffice | ✓ | - | - | - | - | - | - |

## 4. Permission Enforcement Rules

### 4.1 Tenant Isolation
- All database queries include `WHERE tenant_id = ?` clause
- API middleware validates tenant_id against user context
- RLS policies enforced at database level as defense in depth

### 4.2 State-Based Permissions
- **Draft:** Any user with create/edit permission can modify
- **Pending Approval:** Only users with approve permission can change to Approved
- **Approved:** Only users with Post permission can change to Posted
- **Posted:** No modifications allowed; corrections via reversing entries only

### 4.3 Immutable Ledger
- Posted journal entries cannot be UPDATEd or DELETEd
- Corrections require reversing entries or adjusting journal entries
- All corrections logged in audit trail

### 4.4 Password Security Policy
- Passwords hashed with bcrypt (cost factor 12) before storage
- Password never returned in any API response
- Password reset only via secure OTP/email flow
- No user interface displays credential information

### 4.5 Least Privilege Principle
- Users get minimum permissions required for their role
- Branch-specific access enforced automatically
- No role has global write access to all tenants