# Book-Keeper: E2E Test Scenarios

## Overview

This document defines end-to-end test scenarios for the Book-Keeper multi-tenant SaaS accounting platform. These scenarios validate complete user workflows from registration through daily operations.

---

## Test Environment Setup

### Pre-requisite Configuration

```bash
# Start test environment
docker-compose -f docker-compose.test.yml up -d

# Wait for services
sleep 10

# Create test tenant and users
go run scripts/create_test_tenant.go
```

### Test Credentials

| Role | Email | Password |
|------|-------|----------|
| Product Owner | owner@test.com | SecurePassword123! |
| Firm Admin | admin@test.com | SecurePassword123! |
| Accountant | accountant@test.com | SecurePassword123! |
| Cashier | cashier@test.com | SecurePassword123! |
| Viewer | viewer@test.com | SecurePassword123! |

---

## Authentication Flow Scenarios

### Scenario 1: New User Registration

**Feature:** User Registration

**Given** a new business wants to register for Book-Keeper
**When** they submit the registration form with valid details
**Then** they receive:
- Created tenant with default settings (LKR currency, 15% VAT)
- Admin user with product_owner role
- Email verification token

**Test Steps:**

1. Navigate to `https://app.bookkeeper.com/register`
2. Fill registration form:
   - Company Name: "Test Solutions (Pvt) Ltd"
   - Domain: "test-solutions"
   - Admin Email: "admin@test-solutions.com"
   - Admin Password: "SecurePassword123!"
   - Company Type: "firm"
3. Submit form
4. Verify response:
   - HTTP 201 Created
   - Response includes tenant object with domain "test-solutions"
   - Response includes user object with role "product_owner"
   - Response includes verification_token

```gherkin
Given I am on the registration page
When I fill in "company_name" with "Test Solutions (Pvt) Ltd"
And I fill in "domain" with "test-solutions"
And I fill in "admin_email" with "admin@test-solutions.com"
And I fill in "admin_password" with "SecurePassword123!"
And I select "firm" as company type
And I submit the registration form
Then I should see a success message
And a tenant should be created with domain "test-solutions"
And a user with role "product_owner" should be created
```

### Scenario 2: Email Verification Flow

**Feature:** Email Verification

**Given** a user has registered but not verified their email
**When** they click the verification link in the email
**Then** their account status changes to verified

**Test Steps:**

1. Extract verification_token from registration response
2. Navigate to `https://app.bookkeeper.com/auth/verify?token={verification_token}`
3. Submit verification
4. Verify:
   - User status changes to "verified"
   - Dashboard access granted

### Scenario 3: User Login

**Feature:** User Login

**Given** a registered and verified user
**When** they submit their credentials
**Then** they receive JWT tokens and can access the dashboard

**Test Steps:**

1. Navigate to `https://app.bookkeeper.com/login`
2. Enter email: "admin@test.com"
3. Enter password: "SecurePassword123!"
4. Enter tenant domain: "test-solutions"
5. Submit
6. Verify:
   - HTTP 200 OK
   - JWT access token returned
   - User info and tenant info in response
   - Session established

### Scenario 4: Login Rate Limiting

**Feature:** Brute Force Protection

**Given** a user with wrong password
**When** they attempt login 5+ times
**Then** account is locked for 15 minutes

**Test Steps:**

1. Attempt login with wrong password 5 times
2. Verify HTTP 429 response on 6th attempt
3. Verify lockout duration: 15 minutes
4. Wait for lockout to expire
5. Verify login works with correct password

---

## Chart of Accounts Scenarios

### Scenario 5: Create Chart of Accounts

**Feature:** Account Setup

**Given** a logged-in product_owner/admin user
**When** they create new accounts
**Then** accounts are saved with correct codes and types

**Test Steps:**

1. Navigate to Settings > Chart of Accounts
2. Click "Add Account"
3. Enter:
   - Account Code: "1000"
   - Name: "Cash"
   - Type: "asset"
   - Opening Balance: 50000.00
4. Save
5. Verify account appears in list with correct details

**Test Cases:**

| Account Code | Name | Type | Opening Balance |
|--------------|------|------|-----------------|
| 1000 | Cash | asset | 50000.00 |
| 2000 | Accounts Payable | liability | 0.00 |
| 3000 | Capital | equity | 100000.00 |
| 4000 | Sales | revenue | 0.00 |
| 5000 | Rent | expense | 0.00 |
| 6000 | Cost of Goods Sold | cogs | 0.00 |

### Scenario 6: Account Validation

**Feature:** Account Code Validation

**Given** a user trying to create an account
**When** they enter invalid account data
**Then** appropriate validation errors display

**Test Steps:**

1. Attempt to create account with code "7000" (invalid)
2. Verify error: "Account code must be between 1000-6999"
3. Attempt to create account with duplicate code "1000"
4. Verify error: "Account code already exists"

---

## Journal Entry Scenarios

### Scenario 7: Create Journal Entry (Draft)

**Feature:** Journal Entry Creation

**Given** a user with accountant role
**When** they create a balanced journal entry
**Then** entry is saved as draft

**Test Steps:**

1. Navigate to Journal Entries > New Entry
2. Enter:
   - Date: Today's date
   - Description: "Office supplies purchase - Stationery"
   - Reference: "INV-001"
   - Line Items:
     - Account: Cash (1000), Amount: 5000.00, Type: Debit
     - Account: Office Supplies (5000), Amount: 5000.00, Type: Credit
3. Submit as Draft
4. Verify:
   - Entry appears in draft list
   - State: "draft"
   - Balanced: Total Debits = Total Credits

```gherkin
Given I am logged in as an accountant
And I have the following accounts:
  | Code | Name            | Type   |
  | 1000 | Cash            | asset  |
  | 5000 | Office Supplies | expense|
When I create a journal entry with:
  | Date       | 2024-01-15 |
  | Description| Office supplies purchase |
  | Line Items | Cash, 5000.00, debit |
  |            | Office Supplies, 5000.00, credit |
And I save as draft
Then the entry should be created with state "draft"
And total debits should equal total credits
```

### Scenario 8: Submit Journal Entry for Approval

**Feature:** Journal Entry Approval Workflow

**Given** a draft journal entry
**When** user submits for approval
**Then** entry state changes to pending_approval

**Test Steps:**

1. Open draft journal entry
2. Click "Submit for Approval"
3. Verify:
   - State changes to "pending_approval"
   - Approval history entry created
   - Notification sent to approvers

### Scenario 9: Approve Journal Entry

**Feature:** Journal Entry Approval

**Given** a pending journal entry
**When** an accountant or admin approves
**Then** entry state changes to approved

**Test Steps:**

1. Navigate to approval queue
2. Select pending entry
3. Click "Approve"
4. Verify:
   - State: "approved"
   - Approved by: current user
   - Approved timestamp set
   - Entry cannot be edited

### Scenario 10: Post Journal Entry

**Feature:** Journal Entry Posting

**Given** an approved journal entry
**When** user posts it
**Then** entry state changes to posted and balances update

**Test Steps:**

1. Open approved journal entry
2. Click "Post Entry"
3. Verify:
   - State: "posted"
   - Posted timestamp recorded
   - Account balances updated
   - Trial balance still balanced

### Scenario 11: Cancel Journal Entry

**Feature:** Journal Entry Cancellation

**Given** a draft or approved journal entry
**When** user cancels it
**Then** entry state changes to cancelled

**Test Steps:**

1. Open draft entry
2. Click "Cancel Entry"
3. Confirm cancellation
4. Verify:
   - State: "cancelled"
   - Entry marked with cancellation reason
   - No balance impact

```gherkin
Scenario: Cannot cancel posted journal entry
Given a posted journal entry exists
When I try to cancel it
Then I should see an error "Cannot cancel a posted journal entry"
```

### Scenario 12: Unbalanced Entry Prevention

**Feature:** Journal Entry Validation

**Given** a user creating a journal entry
**When** the entry is not balanced
**Then** it cannot be submitted for approval or posted

**Test Steps:**

1. Create journal entry with:
   - Debit: 5000.00
   - Credit: 3000.00
2. Try to submit for approval
3. Verify error: "Journal entry must be balanced"
4. Adjust to balance
5. Verify submission succeeds

---

## Invoice Scenarios

### Scenario 13: Create Invoice

**Feature:** Invoice Creation

**Given** a customer with available credit
**When** user creates an invoice
**Then** invoice is created with correct totals

**Test Steps:**

1. Navigate to Invoices > New Invoice
2. Select Customer: "Test Customer"
3. Add line items:
   - Consulting Services: 10 qty × 5000.00 = 50000.00
   - Tax: 15% = 7500.00
   - Total: 57500.00 LKR
4. Set Due Date: 30 days from invoice date
5. Save
6. Verify:
   - Invoice number generated
   - Status: "draft"
   - Total matches calculated amount
   - Tax calculated correctly at 15%

### Scenario 14: Send Invoice

**Feature:** Invoice Distribution

**Given** a draft invoice
**When** user sends it
**Then** customer receives email and status changes

**Test Steps:**

1. Open invoice
2. Verify customer email exists
3. Click "Send Invoice"
4. Choose send method: Email
5. Verify:
   - Status: "sent"
   - Sent timestamp recorded
   - Email sent to customer

### Scenario 15: Record Partial Payment

**Feature:** Payment Recording

**Given** an invoice with outstanding balance
**When** user records partial payment
**Then** invoice status updates correctly

**Test Steps:**

1. Open sent invoice (total: 57500.00)
2. Click "Record Payment"
3. Enter:
   - Amount: 25000.00
   - Payment Method: Bank Transfer
   - Reference: "TXN-001"
4. Save
5. Verify:
   - Status: "partial"
   - Paid Amount: 25000.00
   - Outstanding: 32500.00
   - Journal entry created for payment

### Scenario 16: Record Full Payment

**Feature:** Invoice Settlement

**Given** an invoice with outstanding balance
**When** user records full payment
**Then** invoice status changes to paid

**Test Steps:**

1. Open partial payment invoice
2. Click "Record Payment"
3. Enter outstanding amount: 32500.00
4. Save
5. Verify:
   - Status: "paid"
   - Paid Amount: 57500.00
   - Outstanding: 0.00
   - Journal entry created

### Scenario 17: Customer Credit Limit Protection

**Feature:** Credit Control

**Given** a customer near credit limit
**When** user creates invoice exceeding limit
**Then** validation error is shown

**Test Steps:**

1. Customer has credit limit: 100,000.00
2. Outstanding: 95,000.00
3. Try to create invoice for: 10,000.00
4. Verify error: "Customer has exceeded credit limit"
5. Reduce invoice to: 5,000.00
6. Verify invoice creates successfully

---

## Reporting Scenarios

### Scenario 18: Generate Trial Balance

**Feature:** Financial Reporting

**Given** posted journal entries
**When** user generates trial balance
**Then** report shows balanced ledger

**Test Steps:**

1. Navigate to Reports > Trial Balance
2. Select as-of date: "2024-01-31"
3. Generate report
4. Verify:
   - Total Debits = Total Credits
   - Cash balance matches posted entries
   - All accounts listed

### Scenario 19: Generate Income Statement

**Feature:** Profit & Loss Report

**Given** posted journal entries for period
**When** user generates P&L
**Then** report shows correct revenue and expenses

**Test Steps:**

1. Navigate to Reports > Income Statement
2. Enter:
   - Period Start: 2024-01-01
   - Period End: 2024-01-31
3. Generate
4. Verify:
   - Revenue total: Sum of revenue accounts
   - Expense total: Sum of expense accounts
   - Gross Profit: Revenue - COGS
   - Net Income: Gross Profit - Expenses

### Scenario 20: Generate Balance Sheet

**Feature:** Financial Position Report

**Given** posted journal entries
**When** user generates balance sheet
**Then** report shows balanced position

**Test Steps:**

1. Navigate to Reports > Balance Sheet
2. Select as-of date: "2024-01-31"
3. Generate
4. Verify:
   - Assets section populated
   - Liabilities section populated
   - Equity section populated
   - Total Assets = Total Liabilities + Equity

---

## Multi-Tenant Scenarios

### Scenario 21: Tenant Switching

**Feature:** Multi-Tenant Access

**Given** user belongs to multiple tenants
**When** they switch tenants
**Then** data from only selected tenant is visible

**Test Steps:**

1. User logs in to tenant A
2. Create journal entry in tenant A
3. Switch to tenant B via dropdown
4. Verify:
   - No entry for journal entry from tenant A
   - Can create journal entry in tenant B
   - No cross-tenant data leakage

### Scenario 22: Tenant Data Isolation

**Feature:** Data Security

**Given** users from different tenants
**When** they attempt to access each other's data
**Then** access is denied

**Test Steps:**

1. Tenant A user logs in
2. Note a journal entry ID
3. Tenant B user logs in
4. Try to access: `GET /api/v1/journal-entries/{tenantA_entry_id}`
5. Verify: HTTP 404 or 403 returned

---

## Role-Based Access Scenarios

### Scenario 23: Role Permissions - Viewer

**Feature:** Read-Only Access

**Given** a user with viewer role
**When** they try to create journal entry
**Then** action is denied

**Test Steps:**

1. Log in as viewer role user
2. Navigate to Journal Entries
3. Try to click "New Entry"
4. Verify: Button disabled or "Access Denied" error

### Scenario 24: Role Permissions - Cashier

**Feature:** Limited Write Access

**Given** a user with cashier role
**When** they try to approve journal entry
**Then** action is denied

**Test Steps:**

1. Log in as cashier role user
2. Navigate to journal entry approval queue
3. Try to click "Approve"
4. Verify: "Insufficient permissions" error

### Scenario 25: Role Permissions - Accountant

**Feature:** Full Accounting Access

**Given** a user with accountant role
**When** they perform accounting tasks
**Then** all permitted actions succeed

**Test Steps:**

1. Log in as accountant role user
2. Create journal entry ✓
3. Submit for approval ✓
4. Approve own entry ✓
5. Post entry ✓
6. Generate reports ✓
7. Create invoice ✓
8. Record payment ✓

---

## Error Handling Scenarios

### Scenario 26: API Error Response Format

**Feature:** Consistent Error Handling

**Given** an API error occurs
**When** response is returned
**Then** it follows standard format

**Test Steps:**

1. Make request with invalid JWT
2. Verify response:
   ```json
   {
     "error": "UNAUTHORIZED",
     "message": "Authentication token missing or invalid",
     "timestamp": "2024-01-15T10:00:00Z",
     "request_id": "uuid-v4"
   }
   ```

### Scenario 27: Validation Error Detail

**Feature:** User-Friendly Validation Errors

**Given** invalid input submitted
**When** validation fails
**Then** specific field errors are returned

**Test Steps:**

1. Try to create account with short name: "X"
2. Verify response includes:
   - error: "VALIDATION_ERROR"
   - details: {"name": "Must be at least 2 characters"}

---

## Dashboard Scenarios

### Scenario 28: Dashboard Overview

**Feature:** User Dashboard

**Given** a user is logged in
**When** they visit dashboard
**Then** they see relevant information

**Test Steps:**

1. Log in and navigate to dashboard
2. Verify:
   - Welcome message with user name
   - Quick action cards (Record Sale, Record Payment, New Invoice)
   - Key metrics displayed:
     - Cash Balance: Current value
     - Outstanding Invoices: Count
     - To Be Paid: Amount
     - Overdue: Amount
   - Recent activity feed populated

### Scenario 29: Key Metrics Accuracy

**Feature:** Data Accuracy

**Given** financial transactions exist
**When** dashboard metrics display
**Then** they reflect actual data

**Test Steps:**

1. Create journal entry posting 10,000.00 to Cash
2. Create invoice for 5,000.00
3. Navigate to dashboard
4. Verify Cash Balance increased by 10,000.00
5. Verify Outstanding Invoices includes new invoice

---

## Edge Cases and Negative Scenarios

### Scenario 30: Concurrent Modifications

**Feature:** Data Integrity

**Given** two users editing same entry
**When** both try to save changes
**Then** last save wins or conflict is detected

**Test Steps:**

1. User A opens journal entry
2. User B opens same entry
3. User A makes and saves changes
4. User B makes different changes
5. User B tries to save
6. Verify: Conflict resolution or version check

### Scenario 31: Large Data Volume

**Feature:** Performance Under Load

**Given** 10,000+ journal entries
**When** generating reports
**Then** reports complete within acceptable time

**Test Steps:**

1. Seed database with 10,000 journal entries
2. Generate trial balance report
3. Verify: Completes in < 5 seconds
4. Verify: Pagination works correctly

### Scenario 32: Invalid Date Range

**Feature:** Input Validation

**Given** user specifies invalid date range
**When** generating report
**Then** validation error is returned

**Test Steps:**

1. Navigate to Income Statement
2. Enter:
   - Start Date: 2024-12-31
   - End Date: 2024-01-01
3. Submit
4. Verify error: "Start date must be before end date"

---

## Test Data Summary

### Per-Test Reset Strategy

Each scenario should use unique test data to ensure isolation:

| Entity | Pattern | Example |
|--------|---------|---------|
| Company Name | Test-{timestamp}-{random} | Test-20240115-ABC123 |
| Domain | test-{random} | test-abc123 |
| Invoice Number | TEST-{YYYY}-{NNN} | TEST-2024-001 |
| Reference | TEST-{random} | TEST-ABC123 |

### Data Cleanup

```bash
# After test run
go run scripts/cleanup_test_data.go --tenant test-solutions
```

---

## References

- Unit Testing Guidelines: [testing-strategy.md](./testing-strategy.md)
- API Endpoints: ../04.Development-Contracts/api-documentation.md
- Validation Rules: ../04.Development-Contracts/data-validation.md
- Accounting Rules: ../04.Development-Contracts/accounting-rules.md
- Security: ../04.Development-Contracts/security.md