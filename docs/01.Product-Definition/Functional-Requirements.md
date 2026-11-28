# Book-Keeper: Functional Requirements

## 1. Authentication & Authorization

### 1.1 User Registration
- Firm administrators can create branch user accounts by providing username (email)
- System generates secure random password or sends invitation via email
- Passwords are hashed server-side using bcrypt (cost factor 12) before storage

### 1.2 User Login
- Users authenticate with email and password
- System validates credentials against bcrypt hash
- Upon successful authentication, system issues JWT access/refresh token pair
- Refresh tokens enable session renewal; access tokens are short-lived

### 1.3 Password Management
- Users can request password reset via registered email
- System sends OTP or reset link for secure password change
- No user interface displays or exposes plaintext passwords
- Password reset flow validates user identity before allowing change

### 1.4 Role-Based Access Control
- Users assigned to predefined roles: Admin, Accountant, Cashier, Salesperson, Viewer
- RBAC enforced at API layer with middleware checks
- Permissions defined per resource and operation (CRUD)

### 1.5 Session Management
- JWT tokens validated on each API request
- Session termination on password change or logout
- Concurrent session limits optional per role configuration

## 2. User Management

### 2.1 User Creation
- **Product Owner Portal:** Create firm-level user accounts with username and initial password (hashed, not visible)
- **Firm Admin Dashboard:** Create branch user accounts (username only; password set via invitation/reset)
- System sends welcome email with password setup instructions

### 2.2 User Administration
- View user list with status indicators (active, offline, deactivated)
- Deactivate users without deleting account history
- Reactivate previously deactivated users

### 2.3 User Assignment
- Assign users to specific branches within their firm
- Users can belong to multiple branches
- Branch access scope enforced via tenant_id filtering

## 3. Firm Management

### 3.1 Firm Creation
- Product Owner creates new firm with firm name and identifier
- Product Owner creates initial admin user for the firm
- System generates secure credentials; admin receives invitation

### 3.2 Firm Administration Dashboard
- View all businesses under the firm
- Search and filter businesses by name or code
- View branch status and subscription information
- Access firm-level financial reports

### 3.3 Firm Settings
- Configure firm profile (name, address, contact)
- Manage notification preferences
- Set default reporting periods

## 4. Business Management

### 4.1 Business Creation
- Firms can create new businesses under their firm
- Each business requires unique business code for system health
- Businesses can be archived (not deleted) when inactive

### 4.2 Business Administration
- View all branches under each business
- Filter branches by status or other criteria
- Generate business-level consolidated reports

## 5. Branch Management

### 5.1 Branch Creation
- Firms can create branches under businesses
- Branch code generated or specified by firm admin
- Branch users created via invitation flow

### 5.2 Branch Status
- Track branch active/inactive state
- Monitor subscription status
- Access branch-specific accounting interface

## 6. Accounting Engine

### 6.1 Chart of Accounts
- Predefined chart of accounts per branch (system accounts)
- User-created custom accounts
- Account types: Asset, Liability, Equity, Income, Expense
- Hierarchical account structure with parent-child relationships
- System accounts locked (is_system = true, immutable)

### 6.2 Four Accounting Books

#### Cash Book
- Record cash receipts and payments
- Track cash sales and deposits to bank
- Record transfers to Petty Cash
- View opening/closing balances
- Daily cash closing verification

#### Sales Journal
- Record cash sales, credit sales, sales returns
- Generate customer invoices
- Track outstanding customer balances
- Support partial payments
- Generate sales reports

#### Petty Cash Book
- Maintain separate petty cash tracking
- Record petty cash allocations and expenses
- Categorize expenses
- Record replenishments
- Support receipts attachment

#### Bank Book
- Record bank deposits and withdrawals
- Track multiple bank accounts per branch
- Support bank reconciliation via CSV import
- Record transfers from cash

### 6.3 Transaction Processing
- Create journal entries with debit/credit line items
- System validates: Σ Debits = Σ Credits before persistence
- State machine: Draft → Pending Approval → Approved → Posted
- Only Posted transactions affect GL balances
- Posted entries cannot be modified

### 6.4 Account Reconciliation
- Bank reconciliation with CSV import and matching
- Petty cash physical verification
- Cash imbalance identification and audit
- End-of-day closing reports

## 7. Invoice Management

### 7.1 Invoice Creation
- Generate invoices from Cash Book or Sales Journal
- Configurable invoice numbering per branch
- Support discount fields and configurable tax (rates in config, not calculation)
- Attach customer to invoice
- Preview before saving

### 7.2 Invoice Types
- Cash invoices (paid immediately)
- Credit invoices (payment due later)
- Partial payment tracking
- Status: Draft, Unpaid, Partially Paid, Paid, Cancelled

### 7.3 Invoice Delivery
- Generate professional PDF invoice
- Download to `Downloads/bookkeeper` folder
- Print directly from browser
- Email delivery option (future)

### 7.4 Invoice Management
- Maintain invoice history with modifications tracked
- View outstanding and overdue invoices
- Generate customer statements

## 8. Customer & Supplier Management

### 8.1 Customer Records
- Create customer profiles with contact information
- Track transaction history per customer
- View outstanding balances and payment history
- Generate customer statements
- Search and filter customer records

### 8.2 Supplier Records
- Create supplier profiles with contact information
- Record supplier bills
- Track supplier payments
- View outstanding supplier balances
- Generate supplier statements

## 9. Financial Reporting

### 9.1 Standard Reports
- **Trial Balance:** List all accounts with debit/credit balances
- **Profit and Loss Statement:** Income statement for selected period
- **Balance Sheet:** Assets = Liabilities + Equity
- **Cash Flow Statement:** Operating, investing, financing activities

### 9.2 Daily Reports
- Cash and bank balances
- Sales totals
- Outstanding receivables
- Cash closing status
- Recent financial transactions

### 9.3 Report Scope
- Generate reports at branch level
- Generate reports at business level (consolidated)
- Generate reports at firm level (all businesses)

### 9.4 Report Export
- Export to PDF format
- Export to CSV format
- Customizable date ranges

## 10. Subscription Management

### 10.1 Subscription Plans
- Monthly subscription plans
- Annual subscription plans (optional discount)
- Branch-level subscription management

### 10.2 Payment Processing
- Manual subscription payment recording
- Upload payment receipt
- Mark subscription as paid for specific branch

### 10.3 Expiration Management
- System tracks subscription expiry dates
- Five-minute recurring notification overlay when expired
- Interface blurs when subscription expired
- Read-only historical access when expired

### 10.4 Access Control on Expiration
- Restrict accounting operations on expiry
- Display expiration notification
- Product Owner can activate access when necessary

## 11. Dashboard & Monitoring

### 11.1 Branch Dashboard
- Display current cash balance
- Display current petty cash balance
- Display bank account balances
- Display daily sales totals
- Display daily cash receipts and payments
- Display outstanding customer invoices
- Display recent financial transactions
- Display daily cash closing status
- Highlight cash imbalances

### 11.2 Firm Dashboard
- Overall performance metrics
- Business-wise performance overview
- Subscription status overview
- User activity monitoring

### 11.3 Audit Monitoring
- Track user activity
- Log all financial transactions
- View audit trail for any transaction

## 12. Audit & Compliance

### 12.1 Audit Trail
- Log all financial transactions with timestamps
- Record user ID, IP address, and timestamp for each action
- Store before/after JSON diffs for modifications
- Immutable audit log entries

### 12.2 Transaction Correction
- Correct unbalanced entries via reversing entries
- Adjust via Adjusting Journal Entries
- Period Locking prevents back-dating to closed periods

### 12.3 Data Integrity
- Database transactions with Serializable isolation
- Row-level locks to prevent race conditions
- Timestamp ordering protocol for high concurrency

## 13. Data Import/Export

### 13.1 Historical Data Import
- Import customers and outstanding balances via CSV
- Import opening balances per accounting book
- Map external accounts to internal Chart of Accounts

### 13.2 Reconciliation Import
- Import bank statements via CSV
- Match imported transactions to existing records
- Record unmatched transactions for review

## 14. System Administration

### 14.1 Product Owner Backoffice
- Create and manage firms
- View system user status (online/offline/deactivated)
- Activate/deactivate firms, businesses, branches
- Override access controls when necessary
- Monitor system health and performance

### 14.2 System Monitoring
- Audit logs for all financial actions
- User activity tracking
- Performance dashboards

## 15. Backup & Recovery

### 15.1 Automated Backups
- Regular database backups
- Point-in-time recovery (PITR) capability
- Retention policy for backup files

### 15.2 Recovery Procedures
- Restore from backup in case of data corruption
- Minimal data loss recovery
- Documented disaster recovery plan