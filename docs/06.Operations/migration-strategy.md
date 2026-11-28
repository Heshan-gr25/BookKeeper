# Book-Keeper: Migration Strategy

## Overview

This document defines the migration strategy for transitioning existing accounting systems to Book-Keeper's multi-tenant SaaS platform. The strategy covers data migration, tenant onboarding, and cutover procedures.

---

## Migration Approaches

### In-Place Migration

Directly migrate data into the production environment.

**Use Cases:** Small tenants, limited downtime acceptable, simple data structures.

**RTO:** 4-24 hours per tenant
**RPO:** 1-24 hours (full backup before migration)

### Parallel Migration

Run old and new systems concurrently, then cut over.

**Use Cases:** Large enterprises, zero-downtime requirements, complex integrations.

**RTO:** 15-30 minutes cut-over
**RPO:** Point-in-time from migration completion

### Phased Migration

Migrate tenants in batches over weeks/months.

**Use Cases:** Multi-tenant migrations, regulatory compliance, risk management.

**RTO:** Per-tenant batch duration
**RPO:** Per-tenant batch duration

---

## Pre-Migration Assessment

### Tenant Inventory

```csv
Tenant_ID,Current_System,Data_Volume,Integrations,Cutoff_Date,Risk_Level
T001,"QuickBooks Online",2.5GB,"Stripe,PayPal","2024-03-01","Medium"
T002,"Xero",1.8GB,"None","2024-03-08","Low"
```

### Data Mapping

| Source Table | Target Table | Transformation Required |
|--------------|--------------|-------------------------|
| `Accounts` | `accounts` | Account type mapping, code normalization |
| `Transactions` | `journal_entries` | Debit/credit normalization, tenant_id assignment |
| `Invoices` | `invoices` | Customer ID mapping, VAT calculation |
| `Customers` | `customers` | Field mapping, tax ID validation |
| `Payments` | `payments` | Currency conversion, reference matching |

### Integration Analysis

- **API Connectors**: REST/SOAP endpoints, authentication methods, rate limits
- **File Imports**: CSV/XLSX specifications, encoding, delimiter handling
- **Webhooks**: Event types, delivery guarantees, retry logic

---

## Data Migration Process

### Step 1: Tenant Provisioning

```bash
#!/bin/bash
# Provision new tenant with default configuration
tenant_id=$1
company_name=$2
admin_email=$3

# Create tenant record
curl -X POST /api/v1/admin/tenants \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -d "{
    \"name\": \"$company_name\",
    \"domain\": \"$tenant_id.bookkeeper.com\",
    \"currency\": \"LKR\",
    \"tax_rate\": 15.00,
    \"admin_email\": \"$admin_email\"
  }"

# Initialize default chart of accounts
curl -X POST /api/v1/tenants/$tenant_id/setup \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -d "{\"template\": \"lk_standard\"}"
```

### Step 2: Data Extraction

```python
# Sample extraction script for QuickBooks Online
import requests
import csv
from datetime import datetime

def extract_transactions(tenant_id, auth_token, cutoff_date):
    url = f"https://quickbooks.api.intuit.com/v3/company/{tenant_id}/query"
    headers = {
        "Authorization": f"Bearer {auth_token}",
        "Accept": "application/json"
    }
    query = f"SELECT * FROM JournalEntry WHERE MetaData.CreateTime < '{cutoff_date}'"

    response = requests.get(url, headers=headers, params={"query": query})
    return response.json()["QueryResponse"]["JournalEntry"]

def transform_to_bookkeeper_format(qb_entries):
    bookkeeper_entries = []
    for entry in qb_entries:
        transformed = {
            "date": entry["TxnDate"],
            "description": entry["Name" or "Memo"],
            "lines": [],
            "tenant_id": extract_tenant_id()
        }
        for line in entry.get("JournalEntryLineDetail", []):
            transformed["lines"].append({
                "account_code": normalize_account_code(line["AccountRef"]["value"]),
                "description": line.get("DetailType", "GENERIC"),
                "debit": line.get("Debit", 0),
                "credit": line.get("Credit", 0)
            })
        bookkeeper_entries.append(transformed)
    return bookkeeper_entries
```

### Step 3: Data Transformation

```go
type MigrationTransform struct {
    AccountMappings map[string]string
    TaxRules       map[string]TaxRule
    CurrencyRates  map[string]float64
}

func (t *MigrationTransform) TransformTransaction(src map[string]interface{}) (map[string]interface{}, error) {
    var dest map[string]interface{}
    
    // Map account codes
    if code, ok := src["account_code"].(string); ok {
        if mapped, exists := t.AccountMappings[code]; exists {
            dest["account_code"] = mapped
        } else {
            return nil, fmt.Errorf("unmapped account code: %s", code)
        }
    }
    
    // Convert currency if needed
    if currency != "LKR" {
        rate := t.CurrencyRates[currency]
        dest["amount_lkr"] = src["amount"].(float64) * rate
    }
    
    // Apply tax calculations
    if vatRate := t.getVatRate(src["date"]); vatRate > 0 {
        dest["vat_amount"] = dest["subtotal"].(float64) * vatRate
    }
    
    return dest, nil
}
```

### Step 4: Data Validation

```sql
-- Pre-migration validation queries
SELECT COUNT(*) as total_records FROM source_transactions;

SELECT 
    SUM(CASE WHEN balance_type = 'DEBIT' THEN amount ELSE 0 END) as total_debits,
    SUM(CASE WHEN balance_type = 'CREDIT' THEN amount ELSE 0 END) as total_credits
FROM source_gl_entries
HAVING ABS(total_debits - total_credits) > 0.01;

-- Post-migration validation
SELECT 
    COUNT(*) as migrated_entries,
    COUNT(DISTINCT tenant_id) as tenant_count
FROM journal_entries
WHERE migration_batch_id = $1;

SELECT account_code, SUM(balance) as balance
FROM accounts a
JOIN journal_entries j ON a.id = j.account_id
WHERE j.tenant_id = $2
GROUP BY account_code
HAVING SUM(balance) != 0
ORDER BY account_code;
```

### Step 5: Data Loading

```bash
#!/bin/bash
# Load transformed data into Book-Keeper
batch_id=$1
data_file=$2
tenant_id=$3

# Validate data structure
jq -e '.tenant_id and .transactions' "$data_file" || {
    echo "Invalid data format"
    exit 1
}

# Load via bulk import API
curl -X POST /api/v1/admin/bulk-import \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d @"$data_file"

# Track import status
import_id=$(jq -r '.import_id' "$data_file")
while true; do
    status=$(curl -s /api/v1/admin/import/$import_id/status \
      -H "Authorization: Bearer $ADMIN_TOKEN" | jq -r '.status')
    echo "Import status: $status"
    [ "$status" = "completed" ] && break
    [ "$status" = "failed" ] && { echo "Import failed"; exit 1; }
    sleep 5
done
```

---

## Cutover Strategy

### Pre-Cutover Checklist

| Task | Owner | Status | Deadline |
|------|-------|--------|----------|
| Final data sync completed | Data Engineer | Pending | D-1 |
| User access disabled on old system | Admin | Pending | T-2h |
| DNS records updated | DevOps | Pending | T-0 |
| Integrations reconfigured | Integration Team | Pending | T+4h |
| User training completed | Support | Pending | T+24h |

### Cutover Sequence

```
T-24h: Pre-migration data export
┌─────────────────────────────────────┐
│ Export all source data              │
│ Create migration backup             │
│ Validate export integrity           │
└─────────────────────────────────────┘

T-2h: Read-only mode on source
┌─────────────────────────────────────┐
│ Disable user writes on old system   │
│ Process pending transactions        │
│ Final reconciliation                │
└─────────────────────────────────────┘

T-1h: Load to staging
┌─────────────────────────────────────┐
│ Load transformed data to staging    │
│ Run validation queries              │
│ Address data quality issues         │
└─────────────────────────────────────┘

T-0: Cutover to production
┌─────────────────────────────────────┐
│ Update DNS/application configs      │
│ Enable write access on Book-Keeper  │
│ Monitor system health                 │
└─────────────────────────────────────┘

T+4h: Integration verification
┌─────────────────────────────────────┐
│ Test all integrated workflows       │
│ Validate data flow completeness     │
│ Address integration issues          │
└─────────────────────────────────────┘
```

### Rollback Plan

If critical issues arise during cutover:

```bash
#!/bin/bash
# Rollback to source system
tenant_id=$1
reason=$2

# 1. Disable Book-Keeper writes
kubectl patch deployment bookkeeper-api -p '{"spec":{"replicas":0}}'

# 2. Re-enable old system
# (specific to source system)

# 3. Restore from pre-migration backup
pg_restore -d bookkeeper_db_backup /backups/pre-migration-$tenant_id.dump

# 4. Update DNS to point to old system
aws route53 change-resource-record-sets \
  --hosted-zone-id $ZONE_ID \
  --change-batch '{"Changes":[{"Action":"UPSERT","ResourceRecordSet":{"Name":"'$tenant_id'.bookkeeper.com","Type":"CNAME","TTL":300,"ResourceRecords":[{"Value":"old-system.example.com"}]}}]}'

# 5. Notify stakeholders
echo "Rollback executed for tenant $tenant_id due to: $reason" | mail -s "Migration Rollback" ops@bookkeeper.com
```

---

## Tenant-Specific Considerations

### QuickBooks Migration

```python
def map_quickbooks_account(qb_account_type):
    """Map QuickBooks account types to Book-Keeper"""
    mapping = {
        "Bank": "1000",      # Bank Accounts
        "Accounts Receivable": "1100",  # Trade Receivables
        "Cash": "1010",
        "Credit Card": "1020", # Credit Cards
        "Equity": "3000",      # Capital Accounts
        "Expense": "5000",     # Expenses
        "Fixed Asset": "1500", # Fixed Assets
        "Income": "4000",      # Revenue
        "Other Asset": "1600",
        "Other Expense": "5500",
        "Other Liability": "2000",
        "Long Term Liability": "2100"
    }
    return mapping.get(qb_account_type, "9999")  # Unmapped
```

### Xero Migration

```python
def transform_xero_invoice(xero_invoice):
    """Transform Xero invoice to Book-Keeper format"""
    return {
        "invoice_number": xero_invoice["InvoiceNumber"],
        "issue_date": xero_invoice["Date"],
        "due_date": xero_invoice["DueDate"],
        "customer_id": map_xero_contact(xero_invoice["ContactID"]),
        "line_items": [
            {
                "account_code": map_xero_account(li["AccountCode"]),
                "description": li["Description"],
                "quantity": li["Quantity"],
                "unit_amount": li["UnitAmount"],
                "tax_type": "output_vat_15" if xero_invoice["TypeName"] == "Sales" else "none"
            }
            for li in xero_invoice["LineItems"]
        ],
        "status": "posted" if xero_invoice["Status"] == "PAID" else "sent"
    }
```

### Excel/CSV Import

```python
import pandas as pd
from io import StringIO

def validate_csv_schema(df, expected_columns):
    """Validate CSV has expected structure"""
    missing = set(expected_columns) - set(df.columns)
    if missing:
        raise ValueError(f"Missing columns: {missing}")
    
    # Check required fields not empty
    for col in ['date', 'account_code', 'amount']:
        if df[col].isnull().any():
            raise ValueError(f"Column {col} contains null values")
    
    return True

def normalize_csv_data(df):
    """Normalize CSV data to Book-Keeper format"""
    df['date'] = pd.to_datetime(df['date'], errors='coerce')
    df['amount'] = pd.to_numeric(df['amount'], errors='coerce')
    
    # Handle credit/debit columns
    if 'debit' in df.columns and 'credit' in df.columns:
        df['amount'] = df['debit'].fillna(0) + df['credit'].fillna(0)
        df['direction'] = df.apply(
            lambda r: 'debit' if r['debit'] > r['credit'] else 'credit',
            axis=1
        )
    
    return df
```

---

## Post-Migration Validation

### Data Completeness

```sql
-- Verify all source records migrated
WITH source_counts AS (
    SELECT 
        DATE_TRUNC('month', transaction_date) as month,
        COUNT(*) as source_count
    FROM legacy_transactions
    GROUP BY month
),
target_counts AS (
    SELECT 
        DATE_TRUNC('month', entry_date) as month,
        COUNT(*) as target_count
    FROM journal_entries
    WHERE source_system = 'legacy'
    GROUP BY month
)
SELECT 
    s.month,
    s.source_count,
    t.target_count,
    ABS(s.source_count - t.target_count) as variance
FROM source_counts s
LEFT JOIN target_counts t ON s.month = t.month
ORDER BY s.month DESC;
```

### Trial Balance Verification

```sql
-- Compare account balances before and after
SELECT 
    a.code,
    a.name,
    legacy.balance as legacy_balance,
    bookkeeper.balance as bookkeeper_balance,
    ABS(legacy.balance - bookkeeper.balance) as difference,
    CASE 
        WHEN ABS(legacy.balance - bookkeeper.balance) > 0.01 THEN 'MISMATCH'
        ELSE 'MATCH'
    END as status
FROM accounts a
JOIN (
    SELECT account_id, SUM(balance) as balance
    FROM legacy_account_balances
    WHERE as_of_date = 'migration_date'
    GROUP BY account_id
) legacy ON a.id = legacy.account_id
JOIN (
    SELECT account_id, SUM(balance) as balance
    FROM account_balances
    WHERE as_of_date = 'migration_date'
    GROUP BY account_id
) bookkeeper ON a.id = bookkeeper.account_id
ORDER BY a.code
HAVING ABS(legacy.balance - bookkeeper.balance) > 0.01;
```

### Reconciliation Reports

```sql
-- Generate reconciliation report
SELECT 
    DATE_TRUNC('month', entry_date) as period,
    COUNT(*) as total_entries,
    SUM(CASE WHEN source_system IS NOT NULL THEN 1 ELSE 0 END) as migrated_entries,
    ROUND(100.0 * COUNT(CASE WHEN source_system IS NOT NULL THEN 1 END) / COUNT(*), 2) as migration_rate
FROM journal_entries
WHERE entry_date >= 'migration_start_date'
GROUP BY period
ORDER BY period DESC;
```

---

## Communication Plan

### Pre-Migration

| Audience | Channel | Message | Timing |
|----------|---------|---------|--------|
| All Users | Email/In-App | Migration announcement, timeline, impact | 2 weeks prior |
| Admins | Email/Meeting | Technical prep, data freeze coordination | 1 week prior |
| Integration Partners | Portal/API | API changes, new endpoints, deprecation timeline | 3 weeks prior |

### During Migration

| Event | Channel | Message |
|-------|---------|---------|
| Migration started | Status page | System maintenance in progress |
| Cutover initiated | All channels | Brief service interruption expected |
| Migration complete | All channels | Service restored, new features available |

### Post-Migration

| Audience | Channel | Message | Timing |
|----------|---------|---------|--------|
| All Users | Email/In-App | Migration complete, feedback request | Day 1 |
| Admins | Email | Detailed migration report, known issues | Day 1 |
| Support | Internal | Issue tracking, escalation contacts | Ongoing |

---

## Risk Mitigation

### Common Risks

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|------------|
| Data loss | Low | Critical | Pre-migration snapshots, validation scripts |
| Data corruption | Medium | High | Pre/post migration checksums, reconciliation |
| Extended downtime | Medium | High | Parallel migration option, rollback plan |
| Integration failure | Medium | Medium | Integration testing, fallback procedures |
| User adoption issues | High | Medium | Training resources, support escalation |

### Contingency Plans

```yaml
contingencies:
  data_corruption:
    steps:
      - Immediately halt migration
      - Validate source data integrity
      - Revert to last clean backup
      - Investigate root cause
      - Re-run migration from validated source
  
  integration_failure:
    steps:
      - Activate fallback integrations
      - Provide manual data entry bridge
      - Deploy hotfix within 24 hours
      - Update integration documentation
  
  extended_downtime:
    steps:
      - Execute parallel cutover procedure
      - Enable read-only access via API
      - Provide data export upon request
      - Escalate to executive team
```

---

## References

- Backup & Recovery: backup-recovery.md
- Subscription Lifecycle: subscription-lifecycle.md
- Security Framework: ../04.Development-Contracts/security.md
- API Documentation: ../04.Development-Contracts/api-documentation.md