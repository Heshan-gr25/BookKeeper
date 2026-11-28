# Book-Keeper: Data Validation Rules

## Overview

This document defines all data validation rules for the Book-Keeper API. Validation occurs at three layers: request schema, business logic, and database constraints.

---

## Global Validation Principles

### Input Sanitization

- All string inputs are trimmed for leading/trailing whitespace
- HTML content is escaped to prevent XSS
- Maximum string lengths enforced at API boundary
- Numeric precision validated (no more than defined decimal places)

### Validation Layers

1. **Schema Validation** - Request structure and data types (OpenAPI/Pydantic)
2. **Business Validation** - Domain-specific rules and constraints
3. **Database Validation** - NOT NULL, UNIQUE, CHECK constraints

---

## Authentication Data Validation

### Login Request (POST /auth/login)

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| email | string | Yes | Valid email format, max 255 chars |
| password | string | Yes | Min 8 chars, max 128 chars |
| tenant_domain | string | Yes | 3-50 chars, lowercase alphanumeric + hyphens |

### Registration Request (POST /auth/register)

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| company_name | string | Yes | 2-100 characters |
| domain | string | Yes | 3-50 chars, lowercase alphanumeric + hyphens |
| admin_email | string | Yes | Valid email format |
| admin_password | string | Yes | 8-128 chars, uppercase, lowercase, number, special char |
| type | string | No | One of: owner, firm, business, branch |
| metadata.vat_number | string | No | Up to 20 chars, alphanumeric |
| metadata.tax_id | string | No | Up to 20 chars |

---

## Account Validation Rules

### Account Code

```json
{
  "field": "account_code",
  "validation": "Must be 4 digits (1000-6999)",
  "examples": ["1000", "2000", "4000", "5000"]
}
```

### Account Name

| Constraint | Value |
|------------|-------|
| Min length | 2 characters |
| Max length | 100 characters |
| Required | Yes |

### Account Type

Enum: `['asset', 'liability', 'equity', 'revenue', 'expense', 'cogs']`

### Opening Balance

| Constraint | Value |
|------------|-------|
| Min value | 0.00 |
| Max value | 999,999,999,999.99 |
| Decimal places | 2 |

---

## Journal Entry Validation Rules

### Header Validation

| Field | Required | Constraints |
|-------|----------|-------------|
| date | Yes | Valid date, not before tenant creation |
| description | Yes | 1-500 characters, not blank after trim |
| reference | No | 1-50 characters, uppercase alphanumeric |

### Line Item Validation

| Field | Required | Constraints |
|-------|----------|-------------|
| account_id | Yes | Valid UUID, account belongs to tenant |
| amount | Yes | > 0, max 999,999,999,999.99, 2 decimal places |
| debit_credit | Yes | One of: 'debit', 'credit' |
| description | No | 0-200 characters |

### Balance Validation

```go
func validateBalance(entries []JournalEntryLineItem) (bool, float64) {
  var totalDebits, totalCredits float64
  for _, item := range entries {
    if item.DebitCredit == "debit" {
      totalDebits += item.Amount
    } else {
      totalCredits += item.Amount
    }
  }
  difference := math.Abs(totalDebits - totalCredits)
  return difference <= 0.01, difference // 0.01 tolerance for floating point
}
```

### Validation Error Response

```json
{
  "error": "VALIDATION_ERROR",
  "message": "Request validation failed",
  "details": {
    "amount": "Must be greater than 0",
    "debit_credit": "Must be 'debit' or 'credit'",
    "date": "Must be a valid date"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Invoice Validation Rules

### Invoice Header

| Field | Required | Constraints |
|-------|----------|-------------|
| customer_id | Yes | Valid UUID, customer belongs to tenant |
| invoice_number | Yes | 1-50 chars, unique per tenant |
| date | Yes | Valid date, not before tenant creation |
| due_date | Yes | Valid date, must be >= invoice date |
| notes | No | 0-1000 characters |

### Line Item Validation

| Field | Required | Constraints |
|-------|----------|-------------|
| item_description | Yes | 1-200 characters |
| quantity | Yes | > 0, max 999,999, max 2 decimal places |
| unit_price | Yes | >= 0, max 999,999,999.99, 2 decimal places |
| tax_rate | Yes | 0-100 (percentage), 1 decimal place |

### Tax Calculation

VAT (Sri Lankan default 15%):

```json
{
  "calculation": {
    "line_total": quantity * unit_price,
    "tax_amount": line_total * (tax_rate / 100),
    "total_amount": line_total + tax_amount
  }
}
```

### Credit Limit Validation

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

---

## Customer Validation Rules

### Customer Code

| Constraint | Value |
|------------|-------|
| Format | CUST-XXX or custom |
| Unique | Within tenant |
| Max length | 20 characters |

### Customer Name

| Constraint | Value |
|------------|-------|
| Required | Yes |
| Min length | 2 characters |
| Max length | 100 characters |

### Email Validation

| Constraint | Value |
|------------|-------|
| Format | Valid RFC 5322 email |
| Max length | 255 characters |
| Unique | Within tenant |

### Phone Validation (Sri Lanka)

| Constraint | Value |
|------------|-------|
| Format | +94 XX XXXXXXX or 0XXXXXXXXX |
| Pattern | `^(?:\+94|0)[0-9]{9,10}$` |

### Address Validation

#### Required Fields

| Field | Max Length |
|-------|------------|
| street | 200 characters |
| city | 100 characters |
| state | 100 characters |
| postal_code | 20 characters |
| country | 2 characters (ISO 3166-1 alpha-2) |

#### Sri Lanka Specific

| City | Postal Code Pattern |
|------|---------------------|
| Colombo | 00100-00700 |
| Gampaha | 10100-11800 |
| Kalutara | 11900-12500 |
| Other | Any 5-6 digit code |

---

## Date Validation Rules

### Date Format

- Storage: ISO 8601 (`YYYY-MM-DD`)
- Input: ISO 8601 only
- Display: DD/MM/YYYY (localized)

### Date Constraints

1. **Not Future Dates** - Cannot create entries with future dates
2. **Tenant Creation Bound** - Cannot have dates before tenant creation
3. **Fiscal Period** - Must fall within open fiscal period

### Date Range Formats

**Period Parameters:**
```
date_from: 2024-01-01
date_to: 2024-01-31
```

**Date Range Validation:**
- `date_from <= date_to`
- Max range: 365 days (configurable)
- Min range: 1 day

---

## Numeric Validation Rules

### Currency Amounts (LKR)

| Rule | Constraint |
|------|------------|
| Minimum | 0.01 LKR (for transactional amounts) |
| Maximum | 999,999,999,999.99 LKR |
| Decimal places | 2 (stored) |
| Rounding | Banker's rounding (half to even) |

### Percentage Rates

| Rule | Constraint |
|------|------------|
| Minimum | 0.0% |
| Maximum | 100.0% |
| Decimal places | 2 |

### Quantity

| Rule | Constraint |
|------|------------|
| Minimum | 0.01 |
| Maximum | 999,999.99 |
| Decimal places | 2 |

---

## Pagination Validation Rules

### Query Parameters

| Parameter | Type | Default | Max | Validation |
|-----------|------|---------|-----|------------|
| page | integer | 1 | N/A | >= 1 |
| limit | integer | 50 | 100 | 1-100 |

### Response Pagination Metadata

```json
{
  "data": [...],
  "total": 150,
  "page": 1,
  "limit": 50,
  "has_more": true
}
```

---

## State Machine Validation

### Journal Entry State Transitions

| From | To | Allowed |
|------|-----|---------|
| draft | pending_approval | ✓ |
| draft | cancelled | ✓ |
| pending_approval | approved | ✓ |
| approved | posted | ✓ |
| approved | cancelled | ✓ |
| posted | cancelled | ✓ |

**Validation Error:**
```json
{
  "error": "BUSINESS_RULE_VIOLATION",
  "message": "Cannot cancel a posted journal entry",
  "details": {
    "current_state": "posted"
  }
}
```

### Invoice State Transitions

| From | To | Allowed |
|------|-----|---------|
| draft | sent | ✓ |
| draft | cancelled | ✓ |
| sent | partial | ✓ |
| sent | paid | ✓ |
| partial | paid | ✓ |
| any | cancelled | Before posting |

---

## File Upload Validation (Future)

### Document Uploads

| Field | Constraint |
|-------|------------|
| File size | Max 10 MB |
| File types | PDF, JPG, PNG, XLSX |
| Filename | 1-255 chars, no path separators |

---

## API Key Validation (Future)

### API Key Format

| Rule | Constraint |
|------|------------|
| Format | `bk_live_` + 32 alphanumeric chars |
| Prefix | `bk_live_` for production, `bk_test_` for test |
| Length | 42 characters total |

---

## Validation Error Codes

| Code | HTTP Status | Description |
|------|-------------|-------------|
| `VALIDATION_ERROR` | 400 | Request validation failed |
| `INVALID_FIELD_FORMAT` | 400 | Field format is invalid |
| `MISSING_REQUIRED_FIELD` | 400 | Required field is missing |
| `FIELD_TOO_LONG` | 400 | String exceeds max length |
| `INVALID_ENUM_VALUE` | 400 | Value not in allowed enum |
| `INVALID_DATE_FORMAT` | 400 | Date not in ISO 8601 format |
| `INVALID_NUMBER_FORMAT` | 400 | Number has invalid format |
| `INVALID_EMAIL_FORMAT` | 400 | Email format is invalid |
| `INVALID_PHONE_FORMAT` | 400 | Phone format is invalid |
| `REFERENCE_NOT_FOUND` | 404 | Referenced resource not found |
| `DUPLICATE_VALUE` | 409 | Value already exists |

---

## Validation Implementation Pattern

### Request Handler

```go
func createJournalEntryHandler(w http.ResponseWriter, r *http.Request) {
  var req CreateJournalEntryRequest

  // Decode and schema validate
  if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
    writeError(w, http.StatusBadRequest, "INVALID_JSON", err.Error())
    return
  }

  // Business validation
  if err := validateJournalEntry(req.Entry, tenantID); err != nil {
    handleValidationError(w, err)
    return
  }

  // Process valid request
  // ...
}
```

### Custom Validation Errors

```go
type ValidationError struct {
  Code    string
  Message string
  Details map[string]interface{}
}

func (e *ValidationError) Error() string {
  return e.Message
}

func handleValidationError(w http.ResponseWriter, err error) {
  switch e := err.(type) {
  case *ValidationError:
    writeError(w, http.StatusBadRequest, e.Code, e.Message, e.Details)
  default:
    writeError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Validation error")
  }
}
```

---

## References

- OpenAPI spec: [openapi.yaml](./openapi.yaml)
- API documentation: [api-documentation.md](./api-documentation.md)
- Error handling: [error-handling.md](./error-handling.md)
- Security: [security.md](./security.md)
- Accounting rules: [accounting-rules.md](./accounting-rules.md)