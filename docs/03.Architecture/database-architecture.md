# Book-Keeper: Database Architecture

## Overview

This document defines the PostgreSQL database architecture for Book-Keeper, a multi-tenant SaaS accounting platform for Sri Lanka.

---

## Database Design Principles

### 1. Multi-Tenant Isolation

**Shared Database, Shared Schema** pattern:
- Single PostgreSQL instance with all tenants
- `tenant_id` column on every tenant-scoped table
- Row-Level Security (RLS) enforced at database level
- Defense-in-depth security approach

### 2. Immutable Ledger

**Financial accuracy and auditability:**
- Write-once, read-many for posted entries
- No UPDATE or DELETE on posted transactions
- Corrections via reversing entries only

### 3. Double-Entry Accounting

**Balanced transactions enforced:**
- Σ Debits = Σ Credits constraint
- Validation at application layer
- Database CHECK constraint final guard

### 4. Performance Optimization

**Indexing and partitioning:**
- Tenant-scoped indexes
- Efficient reporting queries
- Materialized views for caches

---

## Schema Overview

### Tenant Hierarchy Tables

```
tenants
├── id (PK, UUID)
├── type (owner|firm|business|branch)
├── name
├── parent_id (FK → tenants.id)
├── domain
├── status
├── metadata (JSONB)
└── created_at

users
├── id (PK, UUID)
├── tenant_id (FK → tenants.id)
├── email (unique per tenant)
├── password_hash (bcrypt)
├── role
├── status
├── created_at
└── last_login_at

branches
├── id (PK, UUID)
├── tenant_id (FK → tenants.id)
├── business_id (FK → businesses.id)
├── code
├── name
├── timezone
├── currency (default: LKR)
└── created_at
```

### Core Accounting Schema

```
chart_of_accounts
├── id (PK, UUID)
├── tenant_id (FK → tenants.id)
├── code (e.g., "1-1-001")
├── name
├── type (asset|liability|equity|income|expense)
├── is_active
└── created_at

accounts
├── id (PK, UUID)
├── tenant_id (FK → tenants.id)
├── account_code (from COA)
├── name
├── type
├── opening_balance (decimal)
├── balance (computed)
└── created_at

journal_entries
├── id (PK, UUID)
├── tenant_id (FK → tenants.id)
├── date
├── description
├── state (draft|pending_approval|approved|posted)
├── total_debits (computed)
├── total_credits (computed)
├── created_by (FK → users.id)
├── approved_by (FK → users.id)
├── posted_by (FK → users.id)
├── created_at
├── approved_at
└── posted_at

journal_line_items
├── id (PK, UUID)
├── journal_entry_id (FK → journal_entries.id)
├── account_id (FK → accounts.id)
├── amount (decimal(15,2))
├── debit_credit (enum)
├── description
└── sort_order

transactions
├── id (PK, UUID)
├── tenant_id (FK → tenants.id)
├── journal_entry_id (FK → journal_entries.id)
├── date
├── batch_number
├── reference
├── description
└── created_at

invoices
├── id (PK, UUID)
├── tenant_id (FK → tenants.id)
├── invoice_number
├── customer_id (FK → customers.id)
├── date
├── due_date
├── status (draft|sent|partial|paid|cancelled)
├── subtotal (decimal)
├── tax_amount (decimal)
├── total_amount (decimal)
├── paid_amount (decimal)
└── created_at

customers
├── id (PK, UUID)
├── tenant_id (FK → tenants.id)
├── code
├── name
├── email
├── phone
├── address (JSONB)
└── created_at
```

---

## Key Constraints and Indexes

### Tenant Isolation Constraints

```sql
-- Policy applied to all tenant-scoped tables
CREATE POLICY tenant_isolation ON transactions
  USING (tenant_id = current_setting('app.tenant_id')::UUID);

CREATE POLICY tenant_isolation_insert ON transactions
  FOR INSERT WITH CHECK (tenant_id = current_setting('app.tenant_id')::UUID);
```

### Financial Integrity Constraints

```sql
-- Journal entry balance validation
ALTER TABLE journal_entries
ADD CONSTRAINT balanced_debits_credits
CHECK (total_debits = total_credits);

-- Amount validation
ALTER TABLE journal_line_items
ADD CONSTRAINT positive_amount
CHECK (amount > 0);

-- Immutable state constraint
CREATE OR REPLACE FUNCTION prevent_posted_modification()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.state = 'posted' AND (NEW.state != 'posted' OR NEW IS NULL) THEN
        RAISE EXCEPTION 'Cannot modify posted journal entry';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entry_immutable
BEFORE UPDATE ON journal_entries
FOR EACH ROW EXECUTE FUNCTION prevent_posted_modification();
```

### Performance Indexes

```sql
-- Main tenant indexes
CREATE INDEX idx_transactions_tenant_date ON transactions(tenant_id, date DESC);
CREATE INDEX idx_journal_entries_tenant_state ON journal_entries(tenant_id, state);
CREATE INDEX idx_invoices_tenant_status ON invoices(tenant_id, status);

-- Search indexes
CREATE INDEX idx_customers_tenant_name ON customers(tenant_id, name);
CREATE INDEX idx_customers_tenant_search ON customers USING gin(to_tsvector('english', name));

-- Financial indexes
CREATE INDEX idx_transactions_journal ON transactions(journal_entry_id);
CREATE INDEX idx_journal_line_items_journal ON journal_line_items(journal_entry_id);

-- Unique constraints
CREATE UNIQUE INDEX unique_journal_entry_by_date ON journal_entries(tenant_id, date, reference)
  WHERE state != 'cancelled';
```

---

## Row-Level Security (RLS)

### RLS Configuration

```sql
-- Enable RLS on all tenant-scoped tables
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;

-- Application sets tenant context
-- Via middleware: SET app.tenant_id = 'uuid'
```

### RLS Policy Example

```sql
-- Base tenant policy
CREATE POLICY tenant_isolation ON journal_entries
  USING (tenant_id = current_setting('app.tenant_id')::UUID)
  WITH CHECK (tenant_id = current_setting('app.tenant_id')::UUID);

-- Role-based access
CREATE POLICY admin_access ON journal_entries
  USING (
    tenant_id = current_setting('app.tenant_id')::UUID
    AND EXISTS (
      SELECT 1 FROM users
      WHERE id = current_setting('app.user_id')::UUID
      AND tenant_id = current_setting('app.tenant_id')::UUID
      AND role IN ('branch_admin', 'accountant', 'product_owner')
    )
  );

CREATE POLICY viewer_readonly ON journal_entries
  USING (
    tenant_id = current_setting('app.tenant_id')::UUID
    AND EXISTS (
      SELECT 1 FROM users
      WHERE id = current_setting('app.user_id')::UUID
      AND tenant_id = current_setting('app.tenant_id')::UUID
      AND role = 'viewer'
    )
  );
```

---

## Audit Trail System

### Audit Log Schema

```sql
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    user_id UUID NOT NULL,
    action TEXT NOT NULL, -- create, update, delete, approve, post
    resource_type TEXT NOT NULL, -- journal_entry, invoice, account
    resource_id UUID,
    old_values JSONB,
    new_values JSONB,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_tenant ON audit_logs(tenant_id);
CREATE INDEX idx_audit_logs_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at DESC);
```

### Audit Trigger Functions

```sql
CREATE OR REPLACE FUNCTION audit_journals()
RETURNS TRIGGER AS $$
DECLARE
    old_values JSONB;
    new_values JSONB;
BEGIN
    IF TG_OP = 'INSERT' THEN
        new_values := row_to_json(NEW);
        old_values := NULL;
    ELSIF TG_OP = 'UPDATE' THEN
        new_values := row_to_json(NEW);
        old_values := row_to_json(OLD);
    END IF;

    INSERT INTO audit_logs (
        tenant_id, user_id, action, resource_type,
        resource_id, old_values, new_values
    ) VALUES (
        NEW.tenant_id,
        current_setting('app.user_id')::UUID,
        TG_OP,
        TG_TABLE_NAME,
        NEW.id,
        old_values,
        new_values
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journals_audit
AFTER INSERT OR UPDATE ON journal_entries
FOR EACH ROW EXECUTE FUNCTION audit_journals();
```

---

## Database Migrations

### Migration Structure

```sql
-- migrations/001_initial_schema.sql
CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL CHECK (type IN ('owner', 'firm', 'business', 'branch')),
    name TEXT NOT NULL,
    parent_id UUID REFERENCES tenants(id),
    domain TEXT UNIQUE,
    status TEXT DEFAULT 'active',
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('product_owner', 'firm_admin', 'branch_admin', 'accountant', 'cashier', 'salesperson', 'viewer')),
    status TEXT DEFAULT 'active',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_login_at TIMESTAMP WITH TIME ZONE,
    UNIQUE(tenant_id, email)
);

-- migrations/002_journals.sql
CREATE TABLE journal_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    date DATE NOT NULL,
    description TEXT,
    state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'pending_approval', 'approved', 'posted')),
    total_debits DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_credits DECIMAL(15,2) NOT NULL DEFAULT 0,
    created_by UUID NOT NULL REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    posted_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    approved_at TIMESTAMP WITH TIME ZONE,
    posted_at TIMESTAMP WITH TIME ZONE,
    CHECK (total_debits = total_credits)
);
```

---

## Data Flow and Queries

### Typical Read Query with RLS

```sql
-- Application sets tenant context first
SET app.tenant_id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

-- Query automatically filtered by tenant
SELECT 
    j.id,
    j.date,
    j.description,
    j.state,
    j.total_debits,
    j.total_credits,
    a.code as account_code,
    a.name as account_name,
    l.debit_credit,
    l.amount
FROM journal_entries j
LEFT JOIN journal_line_items l ON l.journal_entry_id = j.id
LEFT JOIN accounts a ON a.id = l.account_id
WHERE j.tenant_id = current_setting('app.tenant_id')::UUID
ORDER BY j.date DESC, j.created_at DESC
LIMIT 50;
```

### Financial Report Query

```sql
-- Trial Balance (simplified)
WITH posted_transactions AS (
    SELECT 
        a.account_code,
        a.name as account_name,
        a.type as account_type,
        SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE 0 END) as total_debits,
        SUM(CASE WHEN l.debit_credit = 'credit' THEN l.amount ELSE 0 END) as total_credits
    FROM journal_entries j
    JOIN journal_line_items l ON l.journal_entry_id = j.id
    JOIN accounts a ON a.id = l.account_id
    WHERE j.tenant_id = current_setting('app.tenant_id')::UUID
    AND j.state = 'posted'
    AND j.date <= current_date
    GROUP BY a.account_code, a.name, a.type
)
SELECT 
    account_code,
    account_name,
    account_type,
    total_debits,
    total_credits,
    (total_debits - total_credits) as balance
FROM posted_transactions
ORDER BY account_type, account_code;
```

### Materialized View for Performance

```sql
-- Pre-computed daily balances
CREATE MATERIALIZED VIEW tenant_daily_balances AS
SELECT
    tenant_id,
    date_trunc('day', j.date) as day,
    a.type as account_type,
    a.account_code,
    SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE 0 END) as day_debits,
    SUM(CASE WHEN l.debit_credit = 'credit' THEN l.amount ELSE 0 END) as day_credits
FROM journal_entries j
JOIN journal_line_items l ON l.journal_entry_id = j.id
JOIN accounts a ON a.id = l.account_id
WHERE j.state = 'posted'
GROUP BY tenant_id, date_trunc('day', j.date), a.type, a.account_code;

CREATE INDEX idx_tenant_daily_balances_tenant_day 
ON tenant_daily_balances(tenant_id, day DESC);
```

---

## Connection Pooling and Performance

### PgBouncer Configuration

```ini
[databases]
bookkeeper = host=postgres port=5432 dbname=bookkeeper

[pgbouncer]
pool_mode = transaction
default_pool_size = 50
max_client_conn = 500
reserve_pool_size = 10
max_db_connections = 100
server_reset_query = DISCARD ALL
server_check_delay = 30
```

### Application Connection Pool

```go
type Database struct {
    *pgxpool.Pool
}

func NewDatabase(dsn string) (*Database, error) {
    config, err := pgxpool.ParseConfig(dsn)
    if err != nil {
        return nil, err
    }

    // Configure pool
    config.PoolConfig.MaxConns = 50
    config.PoolConfig.MinConns = 5
    config.PoolConfig.MaxConnLifeTime = time.Hour
    config.PoolConfig.MaxConnIdleTime = time.Minute * 30
    config.PoolConfig.HealthCheckPeriod = time.Minute

    pool, err := pgxpool.NewWithConfig(context.Background(), config)
    if err != nil {
        return nil, err
    }

    return &Database{Pool: pool}, nil
}
```

---

## Backup and Recovery

### Backup Strategy

```bash
#!/bin/bash
# Daily encrypted backup script

DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="bookkeeper_backup_${DATE}.sql.gz"
ENCRYPTED_FILE="${BACKUP_FILE}.gpg"

# Create backup
pg_dump -h $DB_HOST -U $DB_USER $DB_NAME | gzip > $BACKUP_FILE

# Encrypt
gpg --cipher-algo AES256 --symmetric --output $ENCRYPTED_FILE $BACKUP_FILE

# Upload to cloud storage
aws s3 cp $ENCRYPTED_FILE s3://$BACKUP_BUCKET/backups/

# Cleanup
rm $BACKUP_FILE $ENCRYPTED_FILE

# Verify backup (optional)
aws s3 head-object --bucket $BACKUP_BUCKET --key backups/${ENCRYPTED_FILE}
```

### Point-in-Time Recovery

```sql
-- Enable WAL archiving in postgresql.conf
wal_level = replica
max_wal_senders = 3
archive_mode = on
archive_command = 'cp %p /var/lib/postgresql/archive/%f'

-- Base backup command
pg_basebackup -h localhost -D /var/lib/postgresql/basebackup -U replicator -P
```

---

## Schema Documentation

### Entity Relationship Diagram

```
┌─────────────┐       ┌─────────────┐
│   tenants   │       │    users    │
└──────┬──────┘       └──────┬──────┘
       │                     │
       ▼                     ▼
┌─────────────┐       ┌─────────────┐
│  branches   │──────►│ journal_    │
└──────┬──────┘       │   entries   │
       │              └──────┬──────┘
       │                     │
       ▼                     ▼
┌─────────────┐       ┌─────────────┐
│ businesses  │       │ journal_    │
└─────────────┘       │ line_items  │
                      └──────┬──────┘
                             │
                             ▼
                      ┌─────────────┐
                      │ transactions│
                      └─────────────┘
```

### Cardinality

- `tenants` → `users`: 1:N (one tenant has many users)
- `tenants` → `journal_entries`: 1:N
- `journal_entries` → `journal_line_items`: 1:N
- `journal_entries` → `transactions`: 1:N
- `tenants` → `accounts`: 1:N
- `tenants` → `invoices`: 1:N
- `tenants` → `customers`: 1:N

---

## Performance Tuning

### Query Optimization

```sql
-- Analyze query for performance
EXPLAIN (ANALYZE, BUFFERS) 
SELECT * FROM journal_entries 
WHERE tenant_id = $1 AND date BETWEEN $2 AND $3 
ORDER BY date DESC LIMIT 100;

-- Common optimization patterns
-- 1. Use tenant_id in WHERE clause for index usage
-- 2. Avoid SELECT * in production
-- 3. Use LIMIT for pagination
-- 4. Batch operations for bulk inserts
```

### Autovacuum Settings

```sql
ALTER SYSTEM SET autovacuum_vacuum_scale_factor = 0.05;
ALTER SYSTEM SET autovacuum_analyze_scale_factor = 0.02;
ALTER SYSTEM SET autovacuum_max_workers = 4;
ALTER SYSTEM SET autovacuum_naptime = 30;
```

---

## Extensions and Add-ons

### Required Extensions

```sql
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements";
CREATE EXTENSION IF NOT EXISTS "btree_gist";
```

### Recommended Extensions

```sql
-- For time-series data
CREATE EXTENSION IF NOT EXISTS "timescaledb";

-- For document storage
CREATE EXTENSION IF NOT EXISTS "postgres_fdw";
```