# Book-Keeper: Accounting Rules & Business Logic

## Overview

This document defines the accounting rules, business logic, and validation constraints for the Book-Keeper multi-tenant SaaS accounting platform. These rules ensure compliance with Sri Lankan accounting standards and support the double-entry accrual accounting system.

---

## Core Accounting Principles

### Double-Entry Accounting

All transactions must maintain the fundamental equation:

```
Assets = Liabilities + Equity
```

Every journal entry must have **equal total debits and credits**.

### Accrual Basis

- Revenue is recognized when earned (not when cash is received)
- Expenses are recognized when incurred (not when paid)
- Adjusting entries are required for accruals and deferrals

---

## Chart of Accounts

### Account Types (LKR Base Currency)

| Type | Code Range | Normal Balance | Example |
|------|------------|----------------|---------|
| **Assets** | 1000-1999 | Debit | Cash, Inventory, AR |
| **Liabilities** | 2000-2999 | Credit | AP, Loans, Taxes Payable |
| **Equity** | 3000-3999 | Credit | Capital, Retained Earnings |
| **Revenue** | 4000-4999 | Credit | Sales, Service Income |
| **Expenses** | 5000-5999 | Debit | Rent, Utilities, Salaries |
| **Cost of Goods Sold** | 6000-6999 | Debit | Cost of Inventory |

### Account Code Structure

```
XXXX
  ||||
  |||- Last digit: sequential account number
  ||-- Second digit: account category
  |--- First digit: major account category (1-6)
  ---- Type identifier
```

---

## Journal Entry Rules

### Entry Lifecycle State Machine

```
Draft → Pending Approval → Approved → Posted → Cancelled
  ↑                                                ↓
  └──────────────────────────────────────────────┘
```

### State Transitions

| From State | To State | Condition | Role Required |
|------------|----------|-----------|---------------|
| Draft | Pending Approval | Valid entry, balanced | Any authenticated user |
| Pending Approval | Approved | Valid entry | accountant or higher |
| Approved | Posted | Valid entry | accountant or higher |
| Posted | Cancelled | Valid entry | firm_admin or accountant |
| Draft | Cancelled | Entry not approved | creator or admin |

### Validation Rules for Journal Entries

1. **Balance Requirement**
   - Total debits MUST equal total credits
   - Tolerance: 0.01 LKR (for floating point precision)
   ```json
   {
     "error": "BUSINESS_RULE_VIOLATION",
     "message": "Journal entry must be balanced",
     "details": {
       "total_debits": 5000.00,
       "total_credits": 4500.00,
       "difference": 500.00
     }
   }
   ```

2. **Account Validation**
   - Account must exist and belong to tenant
   - Account must be active
   - Cannot use accounts from other tenants

3. **Amount Rules**
   - Each line item amount MUST be > 0
   - Amount precision: 2 decimal places (LKR)
   - Minimum amount: 0.01 LKR

4. **Debit/Credit Assignment**
   - Asset accounts: increase on debit, decrease on credit
   - Liability accounts: increase on credit, decrease on debit
   - Equity accounts: increase on credit, decrease on debit
   - Revenue accounts: increase on credit, decrease on debit
   - Expense accounts: increase on debit, decrease on credit
   - COGS accounts: increase on debit, decrease on credit

### Entry Metadata

| Field | Required | Constraints |
|-------|----------|-------------|
| date | Yes | Cannot be before tenant creation date |
| description | Yes | 1-500 characters |
| reference | No | 1-50 characters, unique per tenant |
| period | No | Fiscal period the entry affects |

---

## Invoice Rules

### Invoice States

```
Draft → Sent → Partial → Paid → Cancelled
                   ↘───────────↗
```

### State Transitions

| From State | To State | Condition |
|------------|----------|-----------|
| Draft | Sent | Valid invoice, customer exists |
| Sent | Partial | Payment recorded < total |
| Sent | Paid | Payment equals total |
| Partial | Paid | Payment covers outstanding |
| Any | Cancelled | Before posting (if journal entry) |

### Invoice Validation Rules

1. **Customer Credit Limit**
   - Proposed invoice total cannot exceed available credit
   - Available credit = Credit Limit - Outstanding Balances

   ```json
   {
     "error": "VALIDATION_ERROR",
     "message": "Customer has exceeded credit limit",
     "details": {
       "credit_limit": 500000.00,
       "current_outstanding": 475000.00,
       "proposed_total": 86250.00,
       "available_credit": 25000.00
     }
   }
   ```

2. **Tax Calculation (Sri Lanka VAT 15%)**
   - VAT is calculated on line item totals
   - Tax inclusive or exclusive per line item setting
   - Default: Tax exclusive

3. **Invoice Number Uniqueness**
   - Must be unique within tenant
   - Format: configurable (default: `INV-{YYYY}-{NNN}`)

### Payment Application Rules

1. **Payment Direction**
   - Payments reduce invoice outstanding balance
   - Payments are applied to oldest outstanding invoices first (FIFO)

2. **Overpayment Handling**
   - Customer overpayments create credit balance
   - Credit balances can be applied to future invoices

---

## Account Balance Rules

### Balance Calculations

Balances are updated via triggers after journal entry posting:

```sql
-- Asset/COGS/Expense accounts: Sum of debits - Sum of credits
UPDATE accounts SET balance = (
  SELECT SUM(CASE WHEN debit_credit = 'debit' THEN amount ELSE -amount END)
  FROM journal_line_items jli
  JOIN journal_entries je ON jli.entry_id = je.id
  WHERE jli.account_id = accounts.id
) WHERE account_type IN ('asset', 'expense', 'cogs');

-- Liability/Equity/Revenue accounts: Sum of credits - Sum of debits
UPDATE accounts SET balance = (
  SELECT SUM(CASE WHEN debit_credit = 'credit' THEN amount ELSE -amount END)
  FROM journal_line_items jli
  JOIN journal_entries je ON jli.entry_id = je.id
  WHERE jli.account_id = accounts.id
) WHERE account_type IN ('liability', 'equity', 'revenue');
```

### Balance Invariants

1. **Trial Balance**
   - Total debits MUST equal total credits
   - Checked periodically and after each entry

2. **Real-time Updates**
   - Account balances update immediately on entry posting
   - No batch processing delays

---

## Sri Lanka Specific Rules

### Tax Configuration

| Tax Type | Default Rate | Notes |
|----------|--------------|-------|
| VAT (General) | 15% | Standard rate for most goods/services |
| VAT (Zero-rated) | 0% | Exports, exempt supplies |
| VAT (Exempt) | N/A | Medical, education, religious services |
| Non-taxable | 0% | Financial services, certain imports |

### Currency Rules

- Base currency: LKR (Sri Lanka Rupee)
- ISO 4217 code: LKR
- Minor unit: 2 decimal places
- Currency symbol: Rs. or ₨

### Date Format

- Storage: ISO 8601 (YYYY-MM-DD)
- Display: DD/MM/YYYY (Sri Lanka standard)
- Fiscal year: Calendar year (Jan 1 - Dec 31)

---

## Reporting Rules

### Trial Balance Generation

Generated from posted journal entries only:

```sql
SELECT
  account_code,
  account_name,
  account_type,
  SUM(balance) as balance,
  CASE
    WHEN account_type IN ('asset', 'expense', 'cogs') 
      THEN SUM(balance) ELSE 0
  END as debit_total,
  CASE
    WHEN account_type IN ('liability', 'equity', 'revenue') 
      THEN SUM(balance) ELSE 0
  END as credit_total
FROM accounts
WHERE has_posted_entries = true
GROUP BY account_code, account_name, account_type;
```

### Income Statement Rules

- Revenue: Credit balances from revenue accounts
- Expenses: Debit balances from expense and COGS accounts
- Gross Profit: Revenue - COGS
- Net Income: Gross Profit - Expenses

### Balance Sheet Rules

- Assets: Debit balances from asset accounts
- Liabilities: Credit balances from liability accounts
- Equity: Credit balances from equity accounts
- Total Assets MUST equal Total Liabilities + Equity

---

## Multi-Tenant Isolation Rules

### Tenant-Specific Constraints

1. **No Cross-Tenant Queries**
   - All queries must include `tenant_id` filter
   - RLS policies enforce this at database level

2. **Chart of Accounts**
   - Each tenant has their own chart of accounts
   - Account codes are tenant-unique

3. **Fiscal Periods**
   - Each tenant defines their own fiscal periods
   - Period boundaries are tenant-specific

4. **Opening Balances**
   - Set once when tenant is created
   - Cannot be modified after first entry is posted

---

## Error Responses for Business Rule Violations

### Common Business Rule Errors

```json
{
  "error": "BUSINESS_RULE_VIOLATION",
  "message": "Cannot cancel a posted journal entry",
  "details": {
    "current_state": "posted"
  }
}
```

```json
{
  "error": "BUSINESS_RULE_VIOLATION",
  "message": "Cannot modify a posted journal entry",
  "details": {
    "entry_state": "posted",
    "allowed_states": ["draft", "pending_approval"]
  }
}
```

```json
{
  "error": "BUSINESS_RULE_VIOLATION",
  "message": "Journal entry requires approval before posting",
  "details": {
    "entry_id": "uuid-v4",
    "current_state": "draft"
  }
}
```

---

## Validation in API Layer

### Journal Entry Creation

```go
func ValidateJournalEntry(entry JournalEntry) error {
  // Check balance
  if !isBalanced(entry.LineItems) {
    return &BusinessRuleError{
      Code:    "JOURNAL_UNBALANCED",
      Message: "Journal entry must be balanced",
      Details: map[string]interface{}{
        "total_debits":  sumDebits(entry.LineItems),
        "total_credits": sumCredits(entry.LineItems),
      },
    }
  }

  // Check accounts exist and belong to tenant
  for _, item := range entry.LineItems {
    account, err := getAccount(item.AccountID, entry.TenantID)
    if err != nil {
      return &ValidationError{
        Code:    "INVALID_ACCOUNT",
        Message: "Account does not exist or does not belong to tenant",
        Details: map[string]interface{}{
          "account_id": item.AccountID,
        },
      }
    }

    // Validate debit/credit direction based on account type
    if !isValidDirection(account.Type, item.DebitCredit) {
      return &ValidationError{
        Code:    "INVALID_DEBIT_CREDIT",
        Message: "Invalid debit/credit assignment for account type",
        Details: map[string]interface{}{
          "account_type":    account.Type,
          "assigned_value":  item.DebitCredit,
        },
      }
    }
  }

  return nil
}
```

### Invoice Creation

```go
func ValidateInvoice(invoice Invoice) error {
  customer, err := getCustomer(invoice.CustomerID, invoice.TenantID)
  if err != nil {
    return err
  }

  // Calculate outstanding balance
  outstanding := customer.CreditLimit - customer.OutstandingBalance

  if invoice.TotalAmount > outstanding {
    return &ValidationError{
      Code:    "CREDIT_LIMIT_EXCEEDED",
      Message: "Customer has exceeded credit limit",
      Details: map[string]interface{}{
        "credit_limit":        customer.CreditLimit,
        "current_outstanding": customer.OutstandingBalance,
        "proposed_total":      invoice.TotalAmount,
        "available_credit":    outstanding,
      },
    }
  }

  return nil
}
```

---

## References

- OpenAPI spec: [openapi.yaml](./openapi.yaml)
- Database schema: ../03.Architecture/DDL/ddl.md
- Role definitions: ../03.Architecture/system-architecture.md
- API endpoints: [api-documentation.md](./api-documentation.md)