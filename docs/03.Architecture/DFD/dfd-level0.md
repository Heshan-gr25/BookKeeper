# Book-Keeper: Level 0 Data Flow Diagram (DFD)

## Overview

This document defines the Level 0 Data Flow Diagram (DFD) for Book-Keeper, showing the main system boundaries, external entities, and primary data flows. Level 0 DFD provides a high-level overview of system functionality, decomposing the system into its main functional areas.

---

## System Context Diagram

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                                EXTERNAL ENTITIES                                        │
│                                                                                         │
│  ┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐               │
│  │     Client      │       │    Bank API     │       │   Tax Authority   │               │
│  │   (Users)       │       │   (Bank feeds)  │       │   (Tax filing)  │               │
│  └────────┬────────┘       └────────┬────────┘       └────────┬────────┘               │
│           │                         │                         │                         │
│           │ D1                        │ D5                        │ D10                  │
│           ▼                           ▼                           ▼                       │
│  ┌──────────────────────────────────────────────────────────────────────────────┐      │
│  │                                                                              │      │
│  │                    BOOK-KEEPER SYSTEM                                        │      │
│  │                    ┌─────────────────────────┐                               │      │
│  │                    │    BOOK-KEEPER            │                               │      │
│  │                    │   ACCOUNTING SAAS         │                               │      │
│  │                    └───────────┬─────────────┘                               │      │
│  └─────────────────────────┬─────────────────┬───────────────────────────────┘      │
│                            │                 │                                        │
│                            │                 │                                        │
│                            ▼                 ▼                                        │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐                      │
│  │                 │  │                 │  │                 │                      │
│  │   AUTH & USER   │  │   ACCOUNTING    │  │   BUSINESS      │                      │
│  │   MANAGEMENT    │  │   ENGINE        │  │   OPERATIONS    │                      │
│  │                 │  │                 │  │                 │                      │
└───────────────────────┴─────────────────┴─────────────────────────┴──────────────────────┘

```

---

## External Entities and Their Data Flows

### 1. Client / Users

| Data Flow | Type | Description |
|-----------|------|-------------|
| D1 | Outbound | User credentials, authentication request |
| D2 | Inbound | Authenticated session, dashboard data |
| D3 | Outbound | Journal entry data, invoice data, account selections |
| D4 | Inbound | Processed reports, confirmation messages |

### 2. Bank API

| Data Flow | Type | Description |
|-----------|------|-------------|
| D5 | Outbound | Bank feed requests, export data for reconciliation |
| D6 | Inbound | Bank transaction data, balance updates |

### 3. Tax Authority

| Data Flow | Type | Description |
|-----------|------|-------------|
| D7 | Outbound | Tax reports, VAT summaries, compliance data |
| D8 | Inbound | Tax rates, regulatory updates |

---

## Main System Functions (Process 0 - Decomposed into 3 main functions)

### Process 1: AUTH & USER MANAGEMENT

**Purpose:** Handle authentication, authorization, and user/tenant management

**Inputs:**
- D1: User credentials from Client
- D8: Tax/regulatory updates from Tax Authority (for compliance)

**Outputs:**
- D2: Authenticated session, user profile, tenant context
- D4: Error messages, access denied notifications

**Key Activities:**
- User registration and profile management
- Authentication (JWT/Bcrypt validation)
- Role-based access control
- Tenant onboarding and configuration
- Session management

### Process 2: ACCOUNTING ENGINE

**Purpose:** Execute core accounting operations using double-entry principles

**Inputs:**
- D3: Journal entries, invoices, payments from Client
- D6: Bank transaction data from Bank API
- D5: Export data requests from Client/Bank API

**Outputs:**
- D4: Posted entries, generated reports, confirmation messages
- D10: Tax reports to Tax Authority

**Key Activities:**
- Journal entry creation and validation (balance check)
- Four-book accounting (Cash, Sales, Petty Cash, Bank)
- Invoice creation and payment processing
- Account balance calculations
- Financial report generation
- Data export for bank reconciliation

### Process 3: BUSINESS OPERATIONS

**Purpose:** Handle business-specific operations and integrations

**Inputs:**
- D3: Business transactions, customer interactions
- D6: Transaction data from Bank API

**Outputs:**
- D4: Business reports, status updates
- D2: Dashboard metrics

**Key Activities:**
- Customer and supplier management
- Invoice creation and tracking
- Payment application
- Outstanding balances monitoring
- Business intelligence and analytics

---

## Detailed Data Flow Notation

### Entity Symbols

```
┌─────────────────┐    <<External Entity>>
│     Label       │    (Rounded rectangle)
└─────────────────┘

┌─────────────────┐    <<Data Store>>
│     Label       │    (Two parallel lines, open on one side)
└─────────────────┘

┌─────────────────┐    <<Process>>
│     Label       │    ( Rounded rectangle with label P#, PR#, or name )
└─────────────────┘
```

### Data Flow Symbols

```
  ──────►    D#      (Data flow, unidirectional arrow)
  ◄──────    (Negative data flow)
```

---

## Data Stores

### DS1: User & Tenant Database

Stores user accounts, tenant information, roles, and permissions.

```
┌──────────────────────────────────┐
│  DS1: User & Tenant Database      │
│  ─────────────────────────────── │
│  • User credentials              │
│  • Authentication tokens         │
│  • Role assignments              │
│  • Tenant hierarchy              │
│  • Account configurations        │
└──────────────────────────────────┘
```

### DS2: Accounting Database

Stores all accounting data: journal entries, accounts, transactions.

```
┌──────────────────────────────────┐
│  DS2: Accounting Database        │
│  ─────────────────────────────── │
│  • Chart of Accounts             │
│  • Journal Entries               │
│  • Journal Line Items            │
│  • Account Balances              │
│  • Transactions                  │
│  • Financial periods             │
└──────────────────────────────────┘
```

### DS3: Business Database

Stores business-related data: customers, suppliers, invoices.

```
┌──────────────────────────────────┐
│  DS3: Business Database          │
│  ─────────────────────────────── │
│  • Customer records              │
│  • Supplier records              │
│  • Invoice records               │
│  • Invoice line items            │
│  • Payment records               │
└──────────────────────────────────┘
```

---

## Level 0 DFD Complete Diagram

```
                    External Entities
                        
  ┌─────────────┐                     ┌─────────────┐
  │   Client    │                     │   Bank API  │
  │   (Users)   │                     │             │
  └─────┬───────┘                     └─────┬───────┘
        │ D1                                  │ D5
        │                                     │
        ▼                                     ▼
┌─────────────────────────────────────────────────────────┐
│                    BOOK-KEEPER SYSTEM                     │
│                                                           │
│   ┌─────────────────┐    ┌─────────────────┐              │
│   │                 │    │                 │              │
│   │   AUTH & USER   │    │   ACCOUNTING    │              │
│   │   MANAGEMENT    │    │   ENGINE        │              │
│   │   (Process 1)   │    │   (Process 2)   │              │
│   │                 │    │                 │              │
│   └────────┬────────┘    └────────┬────────┘              │
│            │                      │                       │
│            │ D2,D3,D4             │ D3,D4,D10             │
│            ▼                      ▼                       │
│   ┌─────────────────────────────────────────┐             │
│   │              BUSINESS OPERATIONS        │             │
│   │              (Process 3)              │             │
│   │                                         │             │
│   └─────────────────────────────────────────┘             │
│                                                           │
└────────────────────────────┬────────────────────────────────┘
                             │ D2,D4
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Data Stores                                │
│                                                                 │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐  │
│  │ DS1: User &     │  │ DS2: Accounting │  │ DS3: Business   │  │
│  │ Tenant DB       │  │ DB              │  │ DB              │  │
│  └─────────────────┘  └─────────────────┘  └─────────────────┘  │
└─────────────────────────────────────────────────────────────────┘

                              External Entities
                              ┌─────────────┐
                              │ Tax Auth.   │
                              │             │
                              └─────┬───────┘
                                    │ D7,D8
                                    ▼
                              ┌─────────────────┐
                              │  SYSTEM DATA    │
                              │  FLOWS          │
                              └─────────────────┘
```

---

## Data Flow Characteristics

### Real-time vs Batch Processing

| Data Flow | Type | Frequency | Description |
|-----------|------|-----------|-------------|
| D1 | Real-time | On login | User authentication request |
| D2 | Real-time | On access | Dashboard data, session info |
| D3 | Real-time | On action | Transaction entry submission |
| D4 | Real-time | On completion | Confirmation, error messages |
| D5 | Batch | Scheduled | Bank feed sync |
| D6 | Real-time/Batch | Mixed | Bank transactions received |
| D7 | Batch | Period-end | Tax filing reports |
| D8 | One-time | Startup | Tax rate updates |
| D9 | Real-time | On demand | Report generation requests |
| D10 | Batch | Period-end | Tax authority submission |

### Data Flow Volume

```
     ┌──────────────────────────────────┐
     │          D1  D3  D9             │  High volume interactive
     │  ──────►───────►───────►        │  (User actions)
     │                                      │
     │          D2  D4                   │  Response data
     │  ◄───────◄───────◄───────        │
     │                                      │
     │          D6                       │  Medium batch
     │  ──────►                         │  (Bank feeds)
     │                                      │
     │          D5                       │  Medium batch
     │  ◄─────                          │  (Export requests)
     │                                      │
     │          D7  D10                  │  Low volume periodic
     │  ──────►───────►                 │  (Tax/Compliance)
     │                                      │
     │          D8                       │  Very low volume
     │  ◄─────                          │  (Regulatory updates)
     └──────────────────────────────────┘
```

---

## Security Data Flows

### Authentication Flow (D1 → D2)

```
Client D1 ─────►
                    ┌─────────────────────────┐
                    │ Process 1: AUTH & USER  │
                    │ Validation              │
                    │                         │
                    │ 1. Validate email       │
                    │ 2. Verify password hash │
                    │ 3. Check tenant status  │
                    │ 4. Verify role/access   │
                    └───────────┬─────────────┘
                                │
                                ▼
System D2 ─────◄
(JWT Token, Session)
```

### Data Isolation Flow

```
Tenant Data Flow:
┌─────────────────────────────────────────────┐
│ Tenant Context Set via JWT Claims         │
│ ────────────────────────────────────────── │
│ 1. app.tenant_id = UUID from token        │
│ 2. app.user_id = UUID from token          │
│ 3. app.user_role = role from token        │
│ 4. RLS policies enforce tenant isolation  │
└─────────────────────────────────────────────┘
```

---

## Performance Considerations

### Data Flow Optimization

1. **Caching Layer** (Redis/CDN)
   - D2: Cached dashboard metrics
   - Frequently accessed account balances

2. **Materialized Views**
   - D4: Pre-computed financial reports
   - Refreshed on journal posting

3. **Batch Processing**
   - D5/D6: Bank feed synchronization
   - D7/D10: Tax reporting batch jobs

---

## Future Enhancements

### Proposed Additional Flows

| New ID | Description | From | To |
|--------|-------------|------|----|
| D11 | Audit trail request | Client | System |
| D12 | Audit log data | System | Client |
| D13 | Third-party integration | External API | Business Operations |
| D14 | Integration response | Business Operations | External API |

---

## References

- Level 1 DFD: `dfd-level1.md` - Detailed process decomposition
- Data Dictionary: `../data-models.md`
- System Architecture: `../system-architecture.md`
- Database Schema: `../Database-architecture.md`