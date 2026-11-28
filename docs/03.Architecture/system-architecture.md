# Book-Keeper: System Architecture

## Overview

This document defines the technical architecture for Book-Keeper, a multi-tenant SaaS accounting platform for Sri Lankan businesses.

---

## 1. High-Level Architecture

### 1.1 Technology Stack

| Layer | Technology | Rationale |
|-------|------------|-----------|
| **Frontend** | Next.js 14 (App Router) | Type-safe, SSR, excellent performance, good for accounting UIs |
| **Backend** | Go (Golang) 1.22+ | Strong concurrency, excellent performance for financial operations, clean code |
| **Database** | PostgreSQL 15+ | ACID compliance, JSON support, mature ecosystem |
| **API** | REST + JSON | Industry standard, simple to implement and debug |
| **Deployment** | Docker + VPS | Containerization for consistency, cost-effective for early stage |
| **Caching** | Redis | Session management, background job queuing |
| **File Storage** | S3-compatible (MinIO/Local) | Invoice/document storage |
| **Authentication** | JWT + bcrypt | Secure, stateless sessions |

### 1.2 Architecture Style

**Modular Monolith** with clear boundaries:
- Single deployable unit for simplicity
- Separate modules for Accounting, Invoicing, Users, Subscriptions, Reports
- Database boundaries enforced by `tenant_id` and RLS
- Easy migration to microservices later

---

## 2. Multi-Tenant Data Model

### 2.1 Tenant Hierarchy

```
Product Owner
    │
    └── Firm
        │
        └── Business
            │
            └── Branch (tenant boundary)
                │
                ├── Users
                ├── Accounting Books
                │   ├── Cash Book
                │   ├── Sales Journal
                │   ├── Petty Cash Book
                │   └── Bank Book
                ├── Customers/Suppliers
                └── Transactions
```

### 2.2 Tenant Isolation Strategy

**Shared Database, Shared Schema** with:

| Mechanism | Purpose |
|-----------|---------|
| `tenant_id` column | Primary discriminator on every tenant-scoped table |
| RLS Policies | Defense-in-depth at database level |
| Connection Pool | Tenant-aware connection handling |

**RLS Policy Example:**
```sql
CREATE POLICY tenant_isolation ON transactions
  USING (tenant_id = current_setting('app.tenant_id')::UUID);
```

---

## 3. Database Schema

### 3.1 Core Tables

#### Tenants
```
tenants
├── id (PK, UUID)
├── type (owner|firm|business|branch)
├── name
├── parent_id (FK to tenants.id)
├── domain
├── status
└── metadata (JSONB)
```

#### Users
```
users
├── id (PK, UUID)
├── tenant_id (FK to tenants.id)
├── email (unique per tenant)
├── password_hash (bcrypt, cost 12)
├── role (enum)
├── status
├── created_at
└── last_login_at
```

#### Accounting Core
```
chart_of_accounts
├── id (PK)
├── tenant_id (FK to tenants)
├── code
├── name
├── type (asset|liability|equity|income|expense)
└── is_active

accounts
├── id (PK)
├── tenant_id
├── account_number
├── name
├── type
└── balance (computed)

journal_entries
├── id (PK)
├── tenant_id
├── date
├── description
├── state (draft|pending_approval|approved|posted)
├── created_by
├── approved_by
├── posted_by
├── created_at
├── approved_at
└── posted_at
```

#### Transactions (Immutable Ledger)
```
transactions
├── id (PK)
├── tenant_id
├── journal_entry_id (FK)
├── account_id (FK to accounts)
├── amount (decimal(15,2))
├── debit_credit (enum)
├── batch_number
└── created_at
```

### 3.2 Key Constraints

- **Sum Validation**: `CHECK (total_debits = total_credits)` on journal entries
- **Immutability**: Only `status` changes on posted entries, no UPDATE/DELETE
- **Composite Unique**: `(tenant_id, reference, period)` for audit trails

---

## 4. API Design

### 4.1 Base URL Structure

```
POST   /api/v1/auth/login
POST   /api/v1/auth/otp/verify
GET    /api/v1/dashboard/metrics
GET    /api/v1/transactions
POST   /api/v1/journal-entries
POST   /api/v1/invoices
PUT    /api/v1/journal-entries/{id}/approve
```

### 4.2 Request/Response Pattern

**Request Context** (via middleware):
```go
type RequestContext struct {
    TenantID    uuid.UUID
    UserID      uuid.UUID
    Role        string
    Permissions []string
}
```

**Standard Response:**
```json
{
  "status": "success",
  "data": { ... },
  "meta": {
    "page": 1,
    "total": 100
  }
}
```

### 4.3 Authentication Flow

1. User logs in with email/password
2. Backend verifies password (bcrypt comparison)
3. Server issues JWT (15 min access, 30 day refresh)
4. All requests include `Authorization: Bearer <token>`
5. Middleware validates token, injects `tenant_id`

---

## 5. Domain Model

### 5.1 Journal Entry Lifecycle (State Machine)

```
[Draft] ────────────────────┐
   │                         │
   │ Edit/Delete (mutable)   │
   │                         │
   ▼                         │
[Pending Approval] ─────┐   │
   │                     │   │
   ├── Approve ──────────┼───┼──► [Approved] ──► [Posted]
   └── Reject ───────────┘   │
                             │
   ┌─────────────────────────┘
   │
   └─ Reverse (correction entry)
```

**Transition Rules:**
- Draft: Any user with create/edit permission
- Pending Approval: User with approval permission
- Approved: User with post permission
- Posted: Immutable (corrections via reversing entries)

### 5.2 Account Types (Chart of Accounts)

| Type | SL Name | Typical Codes |
|------|---------|---------------|
| Asset | ද්‍රව්‍ය | 1xxx |
| Liability | පූර්ණය | 2xxx |
| Equity | සුදු | 3xxx |
| Income | පාලන | 4xxx |
| Expense | පාරදින | 5xxx |

---

## 6. Security Architecture

### 6.1 Password Security

- **Hashing**: bcrypt with cost factor 12
- **Storage**: Never in plaintext, only hash
- **Reset**: Secure OTP/email flow, never display credentials

### 6.2 Data Protection

| Area | Mechanism |
|------|-----------|
| Transport | TLS 1.3 |
| At Rest | PostgreSQL TDE (optional), S3 SSE |
| Backup | Daily encrypted dumps |
| RLS | Database-level tenant isolation |
| API Keys | Scoped, rotated quarterly |

### 6.3 Audit Trail

Every financial action logged:
```
audit_logs
├── id (PK)
├── tenant_id
├── user_id
├── action (enum)
├── resource_type
├── resource_id
├── old_values (JSONB)
├── new_values (JSONB)
├── ip_address
└── created_at
```

---

## 7. Background Processing

### 7.1 Worker Queue (Redis)

**Queue Types:**
- `reports` - Report generation
- `exports` - PDF/CSV exports
- `notifications` - Email/SMS sends

**Worker Example (Go):**
```go
type Job struct {
    Type    string `json:"type"`
    Payload any    `json:"payload"`
    Queue   string `json:"queue"`
}
```

---

## 8. File Storage

### 8.1 Invoice Storage

- Location: `s3://bookkeeper-invoices/{tenant_id}/{year}/{month}/{filename}`
- Retention: Permanent (financial records)
- Access: Signed URLs with expiration

### 8.2 Backup Strategy

```
Daily: Full database dump (encrypted)
Weekly: Differential
Monthly: Full + transaction log archive
```

---

## 9. Deployment Architecture

### 9.1 Container Layout

```
┌─────────────────────────────────────┐
│  VPS (Ubuntu 22.04)                │
├─────────────────────────────────────┤
│  nginx (reverse proxy, SSL)        │
├─────────────────────────────────────┤
│  app (Go backend)                  │
│  └── :8080                         │
├─────────────────────────────────────┤
│  web (Next.js SSR)                 │
│  └── :3000                         │
├─────────────────────────────────────┤
│  redis (session/cache)             │
│  └── :6379                         │
├─────────────────────────────────────┤
│  postgres (database)               │
│  └── :5432                         │
├─────────────────────────────────────┤
│  minio (object storage)            │
│  └── :9000                         │
└─────────────────────────────────────┘
```

### 9.2 Environment Variables

```
DB_HOST=postgres
DB_PORT=5432
DB_NAME=bookkeeper
DB_USER=app
REDIS_URL=redis://redis:6379
JWT_SECRET=<random>
BCRYPT_COST=12
TENANT_ID_HEADER=X-Tenant-ID
```

---

## 10. Integration Points

### 10.1 Bank CSV Import Format

```csv
Date,Description,Reference,Debit,Credit
2026-11-28,"Cash Deposit","TRF001",,100000.00
2026-11-27,"Payment to Supplier","SUP001",5000.00,
```

### 10.2 PDF Invoice Template

- HTML/CSS to PDF conversion
- Branded with business logo
- Standard invoice fields per local requirements

---

## 11. Monitoring & Observability

### 11.1 Metrics

| Metric | Tool |
|--------|------|
| Request Latency | Prometheus |
| Error Rate | Prometheus |
| Database Queries | pg_stat_statements |
| Business Metrics | Custom collectors |

### 11.2 Health Checks

- `/health` - Database connectivity
- `/health/tenant` - Tenant-specific check
- `/health/auth` - JWT validation

---

## 12. Scalability Considerations

### 12.1 Vertical Scaling (MVP)

- PostgreSQL read replicas
- Redis clustering
- Load balancer

### 12.2 Horizontal Scaling (Future)

- Database sharding by tenant
- Microservice extraction
- CDN for static assets
- Kubernetes orchestration