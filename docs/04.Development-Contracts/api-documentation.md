# Book-Keeper: API Documentation

## Overview

This document describes the REST API endpoints for Book-Keeper, a multi-tenant SaaS accounting platform. All API requests require JWT authentication with tenant context.

**Base URL:** `https://api.bookkeeper.com/v1`

**Authentication:** Bearer Token (JWT)

**Content-Type:** `application/json`

---

## Authentication Endpoints

### POST /auth/register

Register a new tenant and create admin user.

**Request:**
```json
{
  "company_name": "Acme Solutions (Pvt) Ltd",
  "domain": "acme-bookkeeper",
  "admin_email": "admin@acme.com",
  "admin_password": "SecurePassword123!",
  "type": "firm",
  "metadata": {
    "vat_number": "123456789V",
    "tax_id": "TAX001"
  }
}
```

**Fields:**
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| company_name | string | Yes | Legal company name |
| domain | string | Yes | Subdomain for tenant (3-50 chars, lowercase, alphanumeric) |
| admin_email | string | Yes | Valid email address for admin user |
| admin_password | string | Yes | Min 8 chars, uppercase, lowercase, number, special char |
| type | string | No | owner, firm, business, branch (default: business) |
| metadata | object | No | Additional tenant configuration |

**Success Response (201 - Created):**
```json
{
  "tenant": {
    "id": "uuid-v4",
    "name": "Acme Solutions (Pvt) Ltd",
    "domain": "acme",
    "type": "firm",
    "status": "active",
    "created_at": "2024-01-15T10:30:00Z"
  },
  "user": {
    "id": "uuid-v4",
    "email": "admin@acme.com",
    "role": "product_owner",
    "status": "pending"
  },
  "verification_token": "verification-token-string"
}
```

**Error Responses:**
- `400 Bad Request` - Validation error
- `409 Conflict` - Email or domain already exists
```json
{
  "error": "DOMAIN_TAKEN",
  "message": "Domain 'acme' is already registered"
}
```

---

### POST /auth/login

Authenticate and receive JWT token.

**Request:**
```json
{
  "email": "admin@acme.com",
  "password": "SecurePassword123!",
  "tenant_domain": "acme-bookkeeper"
}
```

**Success Response (200 - OK):**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "Bearer",
  "expires_in": 86400,
  "user": {
    "id": "uuid-v4",
    "email": "admin@acme.com",
    "tenant_id": "uuid-v4",
    "role": "product_owner",
    "permissions": ["read", "write", "approve"]
  },
  "tenant": {
    "id": "uuid-v4",
    "name": "Acme Solutions (Pvt) Ltd",
    "currency": "LKR",
    "tax_rate": 15.0
  }
}
```

**Error Responses:**
- `401 Unauthorized` - Invalid credentials
- `404 Not Found` - Tenant not found

---

### POST /auth/verify

Verify email using verification token.

**Request:**
```json
{
  "token": "verification-token-string"
}
```

**Success Response (200 - OK):**
```json
{
  "status": "verified",
  "message": "Email verified successfully"
}
```

---

### POST /auth/logout

Invalidate current session token.

**Headers:**
```
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

**Success Response (200 - OK):**
```json
{
  "status": "logged_out",
  "message": "Session terminated successfully"
}
```

---

## Account Management Endpoints

### GET /accounts

Retrieve all accounts for the tenant.

**Headers:**
```
Authorization: Bearer <token>
```

**Success Response (200 - OK):**
```json
{
  "data": [
    {
      "id": "uuid-v4",
      "account_code": "1000",
      "name": "Cash",
      "type": "asset",
      "opening_balance": 0.00,
      "balance": 15420.50,
      "is_active": true
    },
    {
      "id": "uuid-v4",
      "account_code": "2000",
      "name": "Accounts Payable",
      "type": "liability",
      "opening_balance": 0.00,
      "balance": 3250.00,
      "is_active": true
    }
  ],
  "total": 2,
  "page": 1,
  "limit": 50
}
```

---

### POST /accounts

Create a new chart of accounts entry.

**Headers:**
```
Authorization: Bearer <token>
```

**Request:**
```json
{
  "account_code": "5000",
  "name": "Office Rent",
  "type": "expense",
  "opening_balance": 0.00
}
```

**Success Response (201 - Created):**
```json
{
  "id": "uuid-v4",
  "account_code": "5000",
  "name": "Office Rent",
  "type": "expense",
  "opening_balance": 0.00,
  "balance": 0.00,
  "is_active": true,
  "created_at": "2024-01-15T14:30:00Z"
}
```

---

### GET /accounts/{accountId}/balance

Get current balance for a specific account.

**Success Response (200 - OK):**
```json
{
  "account_id": "uuid-v4",
  "account_code": "1000",
  "name": "Cash",
  "type": "asset",
  "balance": 15420.50,
  "currency": "LKR",
  "as_of_date": "2024-01-15"
}
```

---

## Journal Entry Endpoints

### GET /journal-entries

Retrieve journal entries with filtering.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| state | string | draft, pending_approval, approved, posted, cancelled |
| date_from | date | Filter by start date (YYYY-MM-DD) |
| date_to | date | Filter by end date (YYYY-MM-DD) |
| page | integer | Page number (default: 1) |
| limit | integer | Items per page (default: 50, max: 100) |

**Success Response (200 - OK):**
```json
{
  "data": [
    {
      "id": "uuid-v4",
      "date": "2024-01-15",
      "description": "Sale to Acme Corp",
      "state": "posted",
      "total_debits": 50000.00,
      "total_credits": 50000.00,
      "created_by": "uuid-v4",
      "created_at": "2024-01-15T09:00:00Z",
      "line_items": [
        {
          "account_id": "uuid-v4",
          "account_code": "4000",
          "name": "Sales Income",
          "amount": 50000.00,
          "debit_credit": "credit"
        },
        {
          "account_id": "uuid-v4",
          "account_code": "1000",
          "name": "Bank",
          "amount": 50000.00,
          "debit_credit": "debit"
        }
      ]
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 50
}
```

---

### POST /journal-entries

Create a new journal entry (draft state).

**Request:**
```json
{
  "date": "2024-01-15",
  "description": "Office supplies purchase",
  "reference": "INV-001",
  "line_items": [
    {
      "account_id": "uuid-v4",
      "amount": 5000.00,
      "debit_credit": "debit",
      "description": "Stationery and supplies"
    },
    {
      "account_id": "uuid-v4",
      "amount": 5000.00,
      "debit_credit": "credit",
      "description": "Accounts Payable"
    }
  ]
}
```

**Validation Rules:**
- `total_debits = total_credits` (must be balanced)
- `amount > 0` for all line items
- `debit_credit` must be 'debit' or 'credit'
- Account must exist and belong to tenant

**Success Response (201 - Created):**
```json
{
  "id": "uuid-v4",
  "date": "2024-01-15",
  "description": "Office supplies purchase",
  "reference": "INV-001",
  "state": "draft",
  "total_debits": 5000.00,
  "total_credits": 5000.00,
  "created_by": "uuid-v4",
  "created_at": "2024-01-15T10:00:00Z",
  "line_items": [
    {
      "id": "uuid-v4",
      "account_id": "uuid-v4",
      "amount": 5000.00,
      "debit_credit": "debit",
      "description": "Stationery and supplies",
      "sort_order": 0
    },
    {
      "id": "uuid-v4",
      "account_id": "uuid-v4",
      "amount": 5000.00,
      "debit_credit": "credit",
      "description": "Accounts Payable",
      "sort_order": 1
    }
  ]
}
```

---

### PUT /journal-entries/{entryId}

Update a journal entry (only in draft state).

**Success Response (200 - OK):**
```json
{
  "id": "uuid-v4",
  "date": "2024-01-15",
  "description": "Office supplies purchase - Updated",
  "state": "draft",
  "total_debits": 6000.00,
  "total_credits": 6000.00,
  "updated_at": "2024-01-15T11:00:00Z"
}
```

---

### POST /journal-entries/{entryId}/submit-for-approval

Submit a draft entry for approval.

**Success Response (200 - OK):**
```json
{
  "id": "uuid-v4",
  "state": "pending_approval",
  "message": "Journal entry submitted for approval"
}
```

---

### POST /journal-entries/{entryId}/approve

Approve a pending entry (requires accountant role).

**Success Response (200 - OK):**
```json
{
  "id": "uuid-v4",
  "state": "approved",
  "approved_by": "uuid-v4",
  "approved_at": "2024-01-15T12:00:00Z",
  "message": "Journal entry approved"
}
```

---

### POST /journal-entries/{entryId}/post

Post an approved entry.

**Success Response (200 - OK):**
```json
{
  "id": "uuid-v4",
  "state": "posted",
  "posted_by": "uuid-v4",
  "posted_at": "2024-01-15T13:00:00Z",
  "balances_updated": true,
  "message": "Journal entry posted successfully"
}
```

---

### POST /journal-entries/{entryId}/cancel

Cancel a journal entry (only if not posted).

**Success Response (200 - OK):**
```json
{
  "id": "uuid-v4",
  "state": "cancelled",
  "cancelled_by": "uuid-v4",
  "cancelled_at": "2024-01-15T14:00:00Z",
  "message": "Journal entry cancelled"
}
```

---

## Invoice Endpoints

### POST /invoices

Create a new invoice.

**Request:**
```json
{
  "customer_id": "uuid-v4",
  "invoice_number": "INV-001-2024",
  "date": "2024-01-15",
  "due_date": "2024-02-15",
  "line_items": [
    {
      "item_description": "Consulting Services",
      "quantity": 10,
      "unit_price": 5000.00,
      "tax_rate": 15.0
    },
    {
      "item_description": "Travel Expenses",
      "quantity": 1,
      "unit_price": 25000.00,
      "tax_rate": 15.0
    }
  ]
}
```

**Success Response (201 - Created):**
```json
{
  "id": "uuid-v4",
  "invoice_number": "INV-001-2024",
  "customer_id": "uuid-v4",
  "date": "2024-01-15",
  "due_date": "2024-02-15",
  "status": "draft",
  "subtotal": 75000.00,
  "tax_amount": 11250.00,
  "total_amount": 86250.00,
  "paid_amount": 0.00,
  "outstanding_amount": 86250.00,
  "currency": "LKR",
  "created_by": "uuid-v4",
  "created_at": "2024-01-15T09:30:00Z",
  "line_items": [
    {
      "id": "uuid-v4",
      "item_description": "Consulting Services",
      "quantity": 10,
      "unit_price": 5000.00,
      "total_amount": 50000.00,
      "tax_rate": 15.0,
      "tax_amount": 7500.00
    },
    {
      "id": "uuid-v4",
      "item_description": "Travel Expenses",
      "quantity": 1,
      "unit_price": 25000.00,
      "total_amount": 25000.00,
      "tax_rate": 15.0,
      "tax_amount": 3750.00
    }
  ]
}
```

---

### POST /invoices/{invoiceId}/send

Send invoice to customer (email).

**Success Response (200 - OK):**
```json
{
  "status": "sent",
  "message": "Invoice sent to customer email",
  "sent_at": "2024-01-15T10:00:00Z"
}
```

---

### POST /invoices/{invoiceId}/record-payment

Record a payment against an invoice.

**Request:**
```json
{
  "amount": 50000.00,
  "payment_method": "bank_transfer",
  "payment_date": "2024-01-20",
  "reference": "TXN-001",
  "notes": "Partial payment received"
}
```

**Success Response (200 - OK):**
```json
{
  "invoice_id": "uuid-v4",
  "status": "partial",
  "total_amount": 86250.00,
  "paid_amount": 50000.00,
  "outstanding_amount": 36250.00,
  "payment_applied": {
    "id": "uuid-v4",
    "amount": 50000.00,
    "payment_method": "bank_transfer",
    "payment_date": "2024-01-20",
    "reference": "TXN-001"
  }
}
```

---

### GET /invoices

List all invoices with filtering.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| status | string | draft, sent, partial, paid, cancelled |
| customer_id | uuid | Filter by customer |
| date_from | date | Filter by start date |
| date_to | date | Filter by end date |
| overdue | boolean | Filter overdue invoices |

**Success Response (200 - OK):**
```json
{
  "data": [
    {
      "id": "uuid-v4",
      "invoice_number": "INV-001-2024",
      "date": "2024-01-15",
      "due_date": "2024-02-15",
      "customer_name": "Acme Corp",
      "status": "partial",
      "subtotal": 75000.00,
      "tax_amount": 11250.00,
      "total_amount": 86250.00,
      "paid_amount": 50000.00,
      "outstanding_amount": 36250.00
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 50
}
```

---

## Reporting Endpoints

### GET /reports/trial-balance

Generate trial balance report.

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| as_of_date | date | No | Report as of date (default: today) |
| account_type | string | No | Filter by account type |

**Success Response (200 - OK):**
```json
{
  "generated_at": "2024-01-15T12:00:00Z",
  "as_of_date": "2024-01-15",
  "currency": "LKR",
  "accounts": [
    {
      "account_code": "1000",
      "name": "Cash",
      "type": "asset",
      "balance": 15420.50,
      "debit_credit": "debit"
    },
    {
      "account_code": "2000",
      "name": "Accounts Payable",
      "type": "liability",
      "balance": 3250.00,
      "debit_credit": "credit"
    }
  ],
  "totals": {
    "debits": 15420.50,
    "credits": 15420.50
  }
}
```

---

### GET /reports/income-statement

Generate income statement (P&L).

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| period_start | date | Yes | Period start date |
| period_end | date | Yes | Period end date |

**Success Response (200 - OK):**
```json
{
  "generated_at": "2024-01-15T12:00:00Z",
  "period_start": "2024-01-01",
  "period_end": "2024-01-15",
  "currency": "LKR",
  "revenue": {
    "total": 1500000.00,
    "breakdown": [
      {
        "account_code": "4000",
        "name": "Sales Income",
        "amount": 1500000.00
      }
    ]
  },
  "expenses": {
    "total": 850000.00,
    "breakdown": [
      {
        "account_code": "5000",
        "name": "Office Rent",
        "amount": 200000.00
      },
      {
        "account_code": "5001",
        "name": "Utilities",
        "amount": 150000.00
      }
    ]
  },
  "gross_profit": 650000.00,
  "net_income": 650000.00
}
```

---

### GET /reports/balance-sheet

Generate balance sheet.

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| as_of_date | date | No | Report as of date (default: today) |

**Success Response (200 - OK):**
```json
{
  "generated_at": "2024-01-15T12:00:00Z",
  "as_of_date": "2024-01-15",
  "currency": "LKR",
  "assets": {
    "current": 450000.00,
    "non_current": 0.00,
    "total": 450000.00
  },
  "liabilities": {
    "current": 325000.00,
    "non_current": 0.00,
    "total": 325000.00
  },
  "equity": {
    "current": 125000.00,
    "total": 125000.00
  },
  "total": 575000.00
}
```

---

## Customer Endpoints

### POST /customers

Create a new customer.

**Request:**
```json
{
  "code": "CUST-001",
  "name": "Acme Corporation",
  "email": "info@acme.com",
  "phone": "+94 77 123 4567",
  "address": {
    "street": "123 Main Street",
    "city": "Colombo",
    "state": "Western",
    "postal_code": "00100",
    "country": "LK"
  },
  "credit_limit": 500000.00
}
```

**Success Response (201 - Created):**
```json
{
  "id": "uuid-v4",
  "code": "CUST-001",
  "name": "Acme Corporation",
  "email": "info@acme.com",
  "phone": "+94 77 123 4567",
  "address": {
    "street": "123 Main Street",
    "city": "Colombo",
    "state": "Western",
    "postal_code": "00100",
    "country": "LK"
  },
  "credit_limit": 500000.00,
  "created_at": "2024-01-15T09:00:00Z"
}
```

---

## Error Response Format

All error responses follow this format:

```json
{
  "error": "ERROR_CODE",
  "message": "Human readable error message",
  "details": {
    "field": "description of validation error",
    "value": "provided_value"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Common Error Codes

| Code | HTTP Status | Description |
|------|-------------|-------------|
| VALIDATION_ERROR | 400 | Request validation failed |
| UNAUTHORIZED | 401 | Invalid or missing authentication |
| FORBIDDEN | 403 | Insufficient permissions |
| NOT_FOUND | 404 | Resource not found |
| CONFLICT | 409 | Resource already exists |
| BUSINESS_RULE_VIOLATION | 422 | Business rule constraint violated |
| INTERNAL_ERROR | 500 | Unexpected server error |

---

## Pagination

All list endpoints support pagination:

**Query Parameters:**
- `page` (default: 1)
- `limit` (default: 50, max: 100)

**Response Includes:**
```json
{
  "data": [...],
  "total": 100,
  "page": 1,
  "limit": 50,
  "has_more": true
}
```

---

## Rate Limiting

| Tier | Requests/Minute | Burst |
|------|-----------------|-------|
| Free | 60 | 10 |
| Pro | 300 | 50 |
| Enterprise | 1000 | 200 |

Rate limit headers are included in responses:
```
X-RateLimit-Limit: 300
X-RateLimit-Remaining: 299
X-RateLimit-Reset: 1640995200
```

---

## Versioning

API versioning is handled via URL path:
- Current version: `/v1/`
- Future versions: `/v2/`, `/v3/`, etc.

---

## Webhook Events

The API supports webhooks for real-time notifications:

| Event | Trigger | Payload |
|-------|---------|---------|
| journal_entry.posted | Journal entry state changes to posted | Entry ID, amounts, timestamp |
| invoice.paid | Invoice status changes to paid | Invoice ID, payment amount |
| invoice.overdue | Invoice past due date | Invoice ID, outstanding amount |

Webhook payloads:
```json
{
  "event": "invoice.paid",
  "tenant_id": "uuid-v4",
  "timestamp": "2024-01-15T12:00:00Z",
  "data": {
    "invoice_id": "uuid-v4",
    "invoice_number": "INV-001-2024",
    "amount": 86250.00
  }
}
```