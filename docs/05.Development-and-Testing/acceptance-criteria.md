# Book-Keeper: Acceptance Criteria

## Overview

This document defines acceptance criteria for user stories and features in the Book-Keeper multi-tenant SaaS accounting platform. Each criterion is testable and verifiable.

---

## User Stories & Acceptance Criteria

### US-001: User Registration

**As a** new business owner
**I want to** register for Book-Keeper
**So that** I can start managing my accounting

**Acceptance Criteria:**

- [ ] Given I am on the registration page, when I submit valid company details, then I receive a 201 response with tenant and user objects
- [ ] Given I submit an already-registered email, then I receive a 409 conflict error with message "Email already exists"
- [ ] Given I submit an invalid email format, then I receive validation error "Invalid email format"
- [ ] Given I submit a password without required complexity, then I receive validation error listing missing requirements
- [ ] Given I submit a domain that's already taken, then I receive a 409 conflict error
- [ ] Given registration completes, then an email is sent with verification link
- [ ] Given registration completes, then a tenant is created with LKR currency and 15% VAT default

### US-002: User Login

**As a** registered and verified user
**I want to** log into my account
**So that** I can access my tenant's data

**Acceptance Criteria:**

- [ ] Given valid credentials and tenant domain, when I submit login form, then I receive 200 with access token, refresh token, user info, and tenant info
- [ ] Given invalid password, when I attempt login, then I receive 401 with "Invalid email or password"
- [ ] Given invalid tenant domain, when I attempt login, then I receive 404 with "Tenant not found or inactive"
- [ ] Given 5 consecutive failed login attempts, then the 6th attempt returns 429 with lockout duration
- [ ] Given a locked account, when I wait for lockout duration, then login with valid credentials succeeds
- [ ] Given successful login, then a session context is set with tenant_id, user_id, and user_role

### US-003: Chart of Accounts Setup

**As a** product owner or firm admin
**I want to** set up my chart of accounts
**So that** I can properly categorize my transactions

**Acceptance Criteria:**

- [ ] Given I create an account with code 1000-6999 and valid name, then account saves successfully
- [ ] Given I create an account with code 7000, then I receive error "Account code must be between 1000-6999"
- [ ] Given I create an account with duplicate code, then I receive error "Account code already exists"
- [ ] Given I create an account with empty name, then I receive error "Name is required"
- [ ] Given I create an account with 101+ characters name, then I receive validation error
- [ ] Given I create an asset account, then normal balance is debit
- [ ] Given I create a liability account, then normal balance is credit
- [ ] Given I create a revenue account, then normal balance is credit
- [ ] Given I create an expense account, then normal balance is debit

### US-004: Journal Entry Creation

**As an** accountant
**I want to** create journal entries
**So that** I can record business transactions

**Acceptance Criteria:**

- [ ] Given I create a balanced journal entry with debits equal to credits, then entry saves as draft
- [ ] Given I create an unbalanced entry, then I receive error "Journal entry must be balanced" with debit/credit totals
- [ ] Given I create an entry with debits 5000 and credits 3000, then error shows difference of 2000
- [ ] Given I create a journal entry with amount <= 0, then I receive validation error "Amount must be greater than 0"
- [ ] Given I select an invalid debit/credit for account type, then I receive error with account type and allowed direction
- [ ] Given I create an entry, then I can submit it for approval
- [ ] Given I create an entry on a future date, then I receive error "Cannot create entries with future dates"
- [ ] Given I create an entry with date before tenant creation, then I receive error

### US-005: Journal Entry Approval Workflow

**As an** accountant or admin
**I want to** approve journal entries
**So that** transactions are validated before posting

**Acceptance Criteria:**

- [ ] Given a draft entry, when I submit for approval, then state changes to pending_approval
- [ ] Given a pending_approval entry, when I approve, then state changes to approved
- [ ] Given an approved entry, when I post, then state changes to posted and balances update
- [ ] Given a posted entry, when I try to cancel, then I receive error "Cannot cancel a posted journal entry"
- [ ] Given a draft entry, when I cancel, then state changes to cancelled
- [ ] Given an approved but not posted entry, when I cancel, then state changes to cancelled

### US-006: Invoice Creation

**As a** salesperson or cashier
**I want to** create and send invoices
**So that** I can bill my customers

**Acceptance Criteria:**

- [ ] Given I create a valid invoice with customer, then invoice saves as draft
- [ ] Given I send a draft invoice, then status changes to sent
- [ ] Given a customer with credit limit 500000 and 475000 outstanding, when I create invoice for 35000, then I receive error showing available credit is 25000
- [] Given I create an invoice with line items, then VAT at 15% is calculated on each line
- [ ] Given I create an invoice, then total = line totals + VAT
- [ ] Given I send an invoice, then customer receives email with invoice link
- [ ] Given an emailed invoice, when customer pays, then I can record the payment

### US-007: Invoice Payment Recording

**As a** cashier
**I want to** record customer payments
**So that** my books reflect actual cash flow

**Acceptance Criteria:**

- [ ] Given an invoice with total 57500.00 and received 25000.00, when I record payment of 25000.00, then invoice status changes to partial with 32500.00 outstanding
- [ ] Given a partial payment invoice, when I record remaining 32500.00, then status changes to paid
- [ ] Given I record a payment, then journal entry is created for the payment amount
- [ ] Given I record payment via bank transfer, then payment method is recorded

### US-008: Trial Balance Generation

**As an** accountant
**I want to** generate trial balance
**So that** I can verify my books are balanced

**Acceptance Criteria:**

- [ ] Given posted journal entries, when I generate trial balance, then all accounts listed with balances
- [ ] Given trial balance, then total debits equal total credits
- [ ] Given cash is debited 5000, when I generate trial balance, then cash shows 5000 debit balance
- [ ] Given revenue is credited 10000, when I generate trial balance, then revenue shows 10000 credit balance

### US-009: Income Statement Generation

**As a** manager or owner
**I want to** view profit and loss
**So that** I can analyze business performance

**Acceptance Criteria:**

- [ ] Given posted transactions in period, when I generate income statement, then revenue from revenue accounts
- [ ] Given posted transactions in period, when I generate income statement, then expenses from expense/COGS accounts
- [ ] Given gross profit of 50000 and expenses of 20000, when I generate income statement, then net income is 30000
- [ ] Given I change date range, then report updates with correct totals

### US-010: Balance Sheet Generation

**As an** accountant
**I want to** generate balance sheet
**So that** I can verify assets = liabilities + equity

**Acceptance Criteria:**

- [ ] Given posted journal entries, when I generate balance sheet, then assets, liabilities, and equity sections are populated
- [ ] Given balance sheet, then total assets equal total liabilities plus equity
- [ ] Given cash asset 100000 and loan liability 50000, when I generate balance sheet, then assets show 100000 and liabilities show 50000

### US-011: Multi-Tenant Isolation

**As a** multi-tenant user
**I want to** access only my tenant's data
**So that** other tenants' data remains private

**Acceptance Criteria:**

- [ ] Given tenant A user creates entry, when tenant B user queries, then tenant A's entry is not visible
- [ ] Given I have access to tenant A, when I try to access tenant B's data via API, then I receive 404 or 403
- [ ] Given I switch tenants, then all queries use the new tenant's context
- [ ] Given a user belongs to multiple tenants, when I switch tenant, then I only see that tenant's data

### US-012: Role-Based Access Control

**As a** user with specific role
**I want to** only access features allowed for my role
**So that** security is maintained

**Acceptance Criteria:**

- [ ] Given a viewer role user, when they try to create journal entry, then they receive access denied
- [ ] Given a cashier role user, when they try to approve journal entry, then they receive "Insufficient permissions"
- [ ] Given an accountant role user, when they create, approve, and post entries, then all actions succeed
- [ ] Given a firm_admin, when they cancel any entry, then action succeeds
- [ ] Given a product_owner, when they manage tenants and users, then they have full access

### US-013: Dashboard Display

**As a** logged-in user
**I want to** see my financial overview
**So that** I can quickly understand my business status

**Acceptance Criteria:**

- [ ] Given user is logged in, when they visit dashboard, then they see welcome message with their name
- [ ] Given user is logged in, when they view dashboard, then quick action cards are visible (Record Sale, Record Payment, New Invoice)
- [ ] Given financial data exists, when user views dashboard, then Cash Balance shows current balance
- [ ] Given outstanding invoices exist, when user views dashboard, then Outstanding Invoices count and amount displayed
- [ ] Given pending payments exist, when user views dashboard, then To Be Paid amount is shown
- [ ] Given overdue invoices exist, when user views dashboard, then Overdue amount is shown
- [ ] Given recent activity exists, when user views dashboard, then recent activity feed shows last 5 transactions

### US-014: Error Response Format

**As a** developer consuming the API
**I want to** receive consistent error responses
**So that** I can handle errors predictably

**Acceptance Criteria:**

- [ ] Given validation error occurs, when API responds, then response includes error code, message, details, timestamp, and request_id
- [ ] Given authentication error occurs, when API responds, then error code is UNAUTHORIZED with appropriate message
- [ ] Given rate limit exceeded, when API responds, then error code is RATE_LIMITED with retry_after_seconds in details
- [ ] Given resource not found, when API responds, then error code is REFERENCE_NOT_FOUND
- [ ] Given business rule violation, when API responds, then error code is BUSINESS_RULE_VIOLATION with relevant details

### US-015: Password Management

**As a** user
**I want to** change my password and reset it if forgotten
**So that** I can maintain account security

**Acceptance Criteria:**

- [ ] Given password requirements, when I set a password without uppercase, then I receive validation error
- [ ] Given password requirements, when I set a password without lowercase, then I receive validation error
- [ ] Given password requirements, when I set a password without number, then I receive validation error
- [ ] Given password requirements, when I set a password without special character, then I receive validation error
- [ ] Given a password of 7 or fewer characters, when I submit, then I receive validation error
- [ ] Given password is 8+ characters with all requirements, when I submit, then password is accepted
- [ ] Given I request password reset, when I provide registered email, then reset email is sent (generic message)
- [ ] Given reset token, when I submit new password, then password is updated and all other sessions invalidated

### US-016: Tenant Creation

**As a** product owner
**I want to** create new tenants
**So that** I can serve new customers

**Acceptance Criteria:**

- [ ] Given valid tenant data, when I create tenant, then tenant record is created with default settings
- [ ] Given tenant creation, then default chart of accounts is created
- [ ] Given LKR currency, when tenant is created, then base currency is LKR
- [ ] Given new tenant, when first journal entry is posted, then opening balances are set

---

## Cross-Cutting Acceptance Criteria

### Data Validation

- [ ] All string inputs are trimmed for leading/trailing whitespace
- [ ] All numeric inputs respect defined precision (2 decimal places for currency)
- [ ] All dates are in ISO 8601 format (YYYY-MM-DD) internally
- [ ] HTML content is escaped to prevent XSS
- [ ] Maximum string lengths are enforced at API boundary

### Security

- [ ] All tenant-scoped tables have Row-Level Security policies
- [ ] All API endpoints validate JWT token presence and validity
- [ ] Password is hashed with bcrypt cost factor 12
- [ ] Access tokens expire after 24 hours
- [ ] Refresh tokens expire after 30 days and are one-time use
- [ ] All requests include tenant context in database session variables

### Performance

- [ ] Trial balance generation completes in < 2 seconds for 100,000 entries
- [ ] Login response is < 500ms under normal load
- [ ] Dashboard loads in < 1 second with data
- [ ] API response for any endpoint is < 500ms under 100 concurrent users

### Audit Trail

- [ ] All journal entry state changes are logged with who, when, and what changed
- [ ] All user actions are logged for audit purposes
- [ ] All approval actions are recorded with approver identity

---

## Test Verification Matrix

| Feature | Unit Test | Integration Test | E2E Test | Manual Test |
|---------|-----------|------------------|----------|-------------|
| User Registration | ✓ | ✓ | ✓ | ✓ |
| Login/Auth | ✓ | ✓ | ✓ | ✓ |
| Chart of Accounts | ✓ | ✓ | ✓ | ✓ |
| Journal Entry | ✓ | ✓ | ✓ | ✓ |
| Approval Workflow | ✓ | ✓ | | ✓ |
| Invoice Creation | | ✓ | ✓ | |
| Payment Recording | | ✓ | ✓ | |
| Reporting | | ✓ | ✓ | |
| Multi-Tenant | ✓ | ✓ | ✓ | ✓ |
| RBAC | | ✓ | ✓ | ✓ |
| Error Handling | ✓ | | | |

---

## References

- Unit Testing Guidelines: [testing-strategy.md](./testing-strategy.md)
- E2E Test Scenarios: [e2e-test-scenarios.md](./e2e-test-scenarios.md)
- OpenAPI Spec: ../04.Development-Contracts/openapi.yaml
- Error Handling: ../04.Development-Contracts/error-handling.md
- Data Validation: ../04.Development-Contracts/data-validation.md
- Security: ../04.Development-Contracts/security.md