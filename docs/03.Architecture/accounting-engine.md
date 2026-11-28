# Book-Keeper: Accounting Engine Design

## Overview

This document defines the accounting engine architecture for Book-Keeper, implementing double-entry accrual accounting across four books: Cash, Sales, Petty Cash, and Bank.

---

## Core Accounting Principles

### Double-Entry Accounting

Every transaction affects at least two accounts:
- **Debit** and **Credit** must always balance
- Σ Debits = Σ Credits for every journal entry
- Violations prevented at application layer with database constraint backup

### Accrual Basis

Revenue recognized when earned, expenses when incurred:
- Sales recorded at invoice date, not payment date
- Expenses recorded when incurred, not when paid
- Adjustments for unpaid invoices and accrued expenses

---

## The Four Books

### 1. Cash Book (Real Account)

**Purpose**: Track actual cash movements
- Records physical cash receipts and payments
- Includes bank deposits and withdrawals
- Primary source for cash flow statements

**Journal Entry Format**:
```
Dr. Bank Account (Asset)     XXXX.00
    Cr. Sales Account (Income)        XXXX.00
[Description: Cash sale - INV-001]
```

**Opening Balances**:
- Physical cash count at period start
- Bank statement balance as of opening date

### 2. Sales Journal (Nominal Account)

**Purpose**: Track credit sales and receivables
- All sales on credit create accounts receivable
- Partial payments reduce balance
- Bad debt provisions as adjustments

**Journal Entry Format**:
```
Dr. Accounts Receivable (Asset)   XXXX.00
    Cr. Sales Account (Income)           XXXX.00
[Description: Invoice #INV-001 to Customer ABC]
```

**Key Events**:
- Invoice creation increases receivable
- Payment receipt decreases receivable
- Bad debt write-off reduces receivable

### 3. Petty Cash Book (Real Account)

**Purpose**: Track small cash expenses
- Limited fund for daily petty cash needs
- Requires vouchers and receipts for all disbursements
- Replenishment entries when fund exhausted

**Journal Entry Format**:
```
Dr. Office Expenses (Expense)      2,500.00
Dr. Petty Cash Balance (Asset)       500.00
    Cr. Cash at Bank (Asset)                 3,000.00
[Description: Petty cash replenishment - Voucher #PC-001]
```

**Process**:
1. Petty cash holder issues vouchers for expenses
2. Receipts submitted with supporting documents
3. Replenishment journal entry created
4. Fund balance reconciled monthly

### 4. Bank Book (Real Account)

**Purpose**: Track bank account movements
- All bank transactions recorded
- Bank charges and interest income/expenses
- Transfer entries between accounts

**Journal Entry Format**:
```
Dr. Cash in Hand (Asset)      XXXX.00
    Cr. Bank Account (Asset)            XXXX.00
[Description: Cash deposit to bank]
```

---

## Journal Entry Lifecycle

### State Machine

```
┌─────────────┐
│   Draft     │ ◄─── Edit/Modify allowed
└─────┬───────┘
      │ Submit for approval
      ▼
┌─────────────────┐
│ Pending Approval│
└─────┬───────┬───┘
      │       │
   Approve   Reject
      │       │
      ▼       │
┌─────────────┴─┐
│   Approved    │ ◄─── Submit for posting
└─────┬───────┘
      │ Post to ledger
      ▼
┌─────────────┐
│   Posted    │ ◄─── Immutable
└─────────────┘
```

### Transitions

| From State | To State | Trigger | Validation |
|------------|----------|---------|------------|
| Draft | Pending Approval | Submit button | User has approval permission |
| Pending Approval | Approved | Approve button | User has approval permission |
| Approved | Posted | Post button | All line items valid |
| Any | Draft | Edit button | User has edit permission |
| Any | Cancelled | Cancel button | User has cancellation permission |

---

## Entry Types

### Standard Journal Entry

**Structure**:
```json
{
  "date": "2026-11-28",
  "description": "Office supplies purchase",
  "line_items": [
    {
      "account_id": "acc-exp-001",
      "amount": 2500.00,
      "debit_credit": "debit"
    },
    {
      "account_id": "acc-bank-001",
      "amount": 2500.00,
      "debit_credit": "credit"
    }
  ]
}
```

### Invoice Entry

**Sales Invoice**:
```
Dr. Accounts Receivable (Asset)   100,000.00
    Cr. Sales Revenue (Income)             100,000.00
[Description: Invoice #INV-001 to Customer ABC - Due: 2026-12-28]
```

**Payment Receipt**:
```
Dr. Bank Account (Asset)           100,000.00
    Cr. Accounts Receivable (Asset)         100,000.00
[Description: Payment received - INV-001]
```

### Purchase Entry

**Supplier Invoice**:
```
Dr. Purchases (Expense)             50,000.00
    Cr. Accounts Payable (Liability)         50,000.00
[Description: Invoice from Supplier XYZ]
```

**Payment to Supplier**:
```
Dr. Accounts Payable (Liability)   50,000.00
    Cr. Bank Account (Asset)                 50,000.00
[Description: Payment to Supplier XYZ - Ref: PAY-001]
```

---

## Validation Rules

### Entry Validation

1. **Balanced Check**: Debits must equal Credits
2. **Zero Amount Check**: Amounts must be > 0
3. **Account Validity**: Account must exist and be active
4. **Date Validity**: Date must not be in future (configurable)
5. **State Check**: Cannot modify posted entries

### Account Validation

```go
func ValidateLineItems(lineItems []LineItem) error {
    var totalDebit, totalCredit decimal.Decimal
    
    for _, item := range lineItems {
        if item.Amount.IsZero() {
            return errors.New("amount cannot be zero")
        }
        
        if item.Amount < 0 {
            return errors.New("amount cannot be negative")
        }
        
        if item.DebitCredit == DebitCreditDebit {
            totalDebit = totalDebit.Add(item.Amount)
        } else {
            totalCredit = totalCredit.Add(item.Amount)
        }
        
        if err := ValidateAccount(item.AccountID); err != nil {
            return err
        }
    }
    
    if !totalDebit.Equal(totalCredit) {
        return errors.New("unbalanced entry: debits do not equal credits")
    }
    
    return nil
}
```

### Account Balance Updates

After posting an entry, update account balances:

```go
func UpdateAccountBalances(ctx context.Context, entry *JournalEntry) error {
    for _, item := range entry.LineItems {
        account, err := repo.GetAccount(ctx, item.AccountID)
        if err != nil {
            return err
        }
        
        if item.DebitCredit == DebitCreditDebit {
            account.Balance = account.Balance.Add(item.Amount)
        } else {
            account.Balance = account.Balance.Sub(item.Amount)
        }
        
        if err := repo.UpdateAccountBalance(ctx, account); err != nil {
            return err
        }
    }
    return nil
}
```

---

## Account Types and Balance Rules

| Account Type | Normal Balance | Increase (Debit) | Decrease (Credit) |
|--------------|----------------|------------------|-------------------|
| Asset | Debit | Increase | Decrease |
| Liability | Credit | Decrease | Increase |
| Equity | Credit | Decrease | Increase |
| Income | Credit | Decrease | Increase |
| Expense | Debit | Increase | Decrease |

### Balance Calculation Logic

```go
func CalculateAccountBalance(accountType AccountType, totalDebits, totalCredits decimal.Decimal) decimal.Decimal {
    switch accountType {
    case AccountTypeAsset, AccountTypeExpense:
        return totalDebits.Sub(totalCredits)
    case AccountTypeLiability, AccountTypeEquity, AccountTypeIncome:
        return totalCredits.Sub(totalDebits)
    default:
        return decimal.Zero
    }
}
```

---

## Financial Reports Generation

### Trial Balance

```sql
SELECT
    a.account_code,
    a.name as account_name,
    a.type as account_type,
    COALESCE(SUM(
        CASE WHEN l.debit_credit = 'debit' THEN l.amount
             ELSE -l.amount
        END
    ), 0) as balance
FROM accounts a
LEFT JOIN journal_line_items l ON l.account_id = a.id
LEFT JOIN journal_entries j ON j.id = l.journal_entry_id
    AND j.tenant_id = $1
    AND j.state = 'posted'
WHERE a.tenant_id = $1
GROUP BY a.id, a.account_code, a.name, a.type
HAVING ABS(COALESCE(SUM(
    CASE WHEN l.debit_credit = 'debit' THEN l.amount
         ELSE -l.amount
    END), 0)) > 0.01
ORDER BY a.account_code;
```

### Income Statement

Query income and expense accounts posted within period:

```sql
WITH period_accounts AS (
    SELECT 
        a.type,
        SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE 0 END) as debits,
        SUM(CASE WHEN l.debit_credit = 'credit' THEN l.amount ELSE 0 END) as credits
    FROM journal_entries j
    JOIN journal_line_items l ON l.journal_entry_id = j.id
    JOIN accounts a ON a.id = l.account_id
    WHERE j.tenant_id = $1
    AND j.state = 'posted'
    AND j.date BETWEEN $2 AND $3
    GROUP BY a.type
)
SELECT
    'Revenue' as category,
    (SELECT credits FROM period_accounts WHERE type = 'income') as revenue,
    NULL as revenue_adj
UNION ALL
SELECT
    'Cost of Goods Sold' as category,
    NULL,
    (SELECT debits FROM period_accounts WHERE type = 'expense' AND account_code LIKE '5-') as cogs
UNION ALL
SELECT
    'Gross Profit' as category,
    NULL,
    NULL as gross_profit_calc;
```

### Balance Sheet

As of specific date:

```sql
SELECT
    a.account_code,
    a.name,
    a.type,
    CASE 
        WHEN a.type IN ('asset', 'expense') 
        THEN COALESCE(SUM(
            CASE WHEN l.debit_credit = 'debit' THEN l.amount 
                 ELSE -l.amount 
            END
        ), 0)
        ELSE COALESCE(SUM(
            CASE WHEN l.debit_credit = 'credit' THEN l.amount 
                 ELSE -l.amount 
            END
        ), 0)
    END as balance
FROM accounts a
LEFT JOIN journal_line_items l ON l.account_id = a.id
LEFT JOIN journal_entries j ON j.id = l.journal_entry_id
WHERE a.tenant_id = $1
AND j.tenant_id = $1
AND (j.state = 'posted' OR j.approved_at <= $2)
GROUP BY a.id, a.account_code, a.name, a.type
ORDER BY a.account_code;
```

---

## Currency Handling

### Base Currency

All transactions recorded in base currency (Sri Lankan Rupee - LKR):

```sql
ALTER TABLE journal_line_items ADD COLUMN amount_lkr DECIMAL(15,2);
ALTER TABLE journal_line_items ADD COLUMN exchange_rate DECIMAL(10,6);
```

### Multi-Currency Support

When foreign currency transactions occur:
1. Record original amount in foreign currency
2. Apply exchange rate at transaction date
3. Store both for audit trail
4. Recalculate on currency revaluation

---

## Period Closing

### Year-End Closing

Create closing journal entries:

```
Dr. Retained Earnings (Equity)    XXXX.00
    Cr. Income Summary (Equity)           XXXX.00
[Description: Close revenue to retained earnings - FY 2026]

Dr. Income Summary (Equity)             XXXX.00
    Cr. Expenses (Expense)                     XXX.00
[Description: Close expenses to income summary - FY 2026]
```

### Opening Balance Entry

```
Dr. Assets (Asset)     XXXX.00
    Cr. Liabilities (Liability)      XXX.00
    Cr. Equity (Equity)             XXX.00
[Description: Opening balances for FY 2027]
```

---

## Correction and Reversals

### Standard Correction

Create reversing entry:

```
Dr. Original Credit Account    XXXX.00
    Cr. Original Debit Account        XXXX.00
[Description: Reversal of ENTRY-001 - Correction]
```

Then create corrected entry:

```
Dr. Correct Debit Account     XXXX.00
    Cr. Correct Credit Account       XXXX.00
[Description: Corrected entry for ENTRY-001-CORRECTED]
```

### Automatic Reversal

Schedule automatic reversal for next period:

```go
func PrepareReversal(entry *JournalEntry) (*JournalEntry, error) {
    reversal := &JournalEntry{
        Date:        time.Now().AddDate(0, 1, 0), // Next month
        Description: fmt.Sprintf("Reversal of %s", entry.Description),
        State:       StateDraft,
        LineItems:   make([]LineItem, len(entry.LineItems)),
    }
    
    for i, item := range entry.LineItems {
        reversal.LineItems[i] = LineItem{
            AccountID:   item.AccountID,
            Amount:      item.Amount,
            DebitCredit: debitCredit(item.DebitCredit), // Swap for reversal
        }
    }
    
    return reversal, nil
}
```

---

## Integration Points

### Bank Integration

CSV import format:
```csv
Date,Description,Reference,Debit,Credit
2026-11-28,"Cash Deposit","TRF001",,100000.00
2026-11-27,"Payment to Supplier","SUP001",5000.00,
```

Import process:
1. Parse CSV
2. Validate date format and amounts
3. Match reference to journal entries
4. Create bank book entries
5. Generate reconciliation report

### Tax Integration

VAT calculations for Sri Lanka (15% standard rate):
```go
func CalculateVAT(baseAmount decimal.Decimal) (subtotal, tax, total decimal.Decimal) {
    tax = baseAmount.Mul(decimal.NewFromFloat(0.15))
    total = subtotal.Add(tax)
    return subtotal, tax, total
}
```

---

## Performance Considerations

### Batch Processing

For bulk operations:
- Use database transactions
- Process 100-1000 entries per batch
- Progress tracking via job queue

### Materialized Views

Pre-computed balances:
```sql
CREATE MATERIALIZED VIEW tenant_account_balances AS
SELECT
    tenant_id,
    account_id,
    SUM(CASE WHEN debit_credit = 'debit' THEN amount 
             ELSE -amount END) as balance
FROM transactions
WHERE state = 'posted'
GROUP BY tenant_id, account_id;

CREATE INDEX idx_tenant_account_balances 
ON tenant_account_balances(tenant_id, account_id);
```

---

## Testing Strategy

### Unit Tests

```go
func TestValidateLineItems_Balanced(t *testing.T) {
    items := []LineItem{
        {Amount: 100, DebitCredit: "debit"},
        {Amount: 100, DebitCredit: "credit"},
    }
    
    err := ValidateLineItems(items)
    assert.NoError(t, err)
}

func TestValidateLineItems_Unbalanced(t *testing.T) {
    items := []LineItem{
        {Amount: 100, DebitCredit: "debit"},
        {Amount: 50, DebitCredit: "credit"},
    }
    
    err := ValidateLineItems(items)
    assert.Error(t, err)
    assert.Contains(t, err.Error(), "unbalanced")
}
```

### Integration Tests

```go
func TestJournalEntry_Post_Lifecycle(t *testing.T) {
    entry := createTestJournalEntry()
    
    // Draft -> Pending Approval
    err := service.SubmitForApproval(entry.ID)
    assert.NoError(t, err)
    
    // Pending Approval -> Approved
    err = service.Approve(entry.ID)
    assert.NoError(t, err)
    
    // Approved -> Posted
    err = service.Post(entry.ID)
    assert.NoError(t, err)
    
    // Verify balance updates
    accounts := getUpdatedBalances()
    assert.True(t, accounts.DebitTotal == accounts.CreditTotal)
}
```