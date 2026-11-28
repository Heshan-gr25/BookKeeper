# Book-Keeper: Data Definition Language (DDL)

## Overview

This document defines the complete Data Definition Language (DDL) for Book-Keeper's PostgreSQL database schema.

---

## Database Initialization

### Extension Setup

```sql
-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements";
CREATE EXTENSION IF NOT EXISTS "btree_gist";
```

---

## Core Schema Definitions

### 1. Tenants Table

```sql
CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL CHECK (type IN ('owner', 'firm', 'business', 'branch')),
    name TEXT NOT NULL,
    parent_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
    domain TEXT UNIQUE,
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_tenants_parent ON tenants(parent_id);
CREATE INDEX idx_tenants_domain ON tenants(domain);
CREATE INDEX idx_tenants_type ON tenants(type);
CREATE INDEX idx_tenants_status ON tenants(status);
```

### 2. Users Table

```sql
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('product_owner', 'firm_admin', 'branch_admin', 'accountant', 'cashier', 'salesperson', 'viewer')),
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'pending')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_login_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT uk_users_tenant_email UNIQUE(tenant_id, email)
);

-- Indexes
CREATE INDEX idx_users_tenant_id ON users(tenant_id);
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_status ON users(status);
```

---

## Accounting Schema

### 3. Chart of Accounts Table

```sql
CREATE TABLE chart_of_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense')),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uk_coa_tenant_code UNIQUE(tenant_id, code)
);

-- Indexes
CREATE INDEX idx_coa_tenant ON chart_of_accounts(tenant_id);
CREATE INDEX idx_coa_type ON chart_of_accounts(type);
CREATE INDEX idx_coa_active ON chart_of_accounts(is_active);
```

### 4. Accounts Table

```sql
CREATE TABLE accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    account_code TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense')),
    opening_balance DECIMAL(15,2) DEFAULT 0,
    balance DECIMAL(15,2) DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uk_accounts_tenant_code UNIQUE(tenant_id, account_code)
);

-- Indexes
CREATE INDEX idx_accounts_tenant ON accounts(tenant_id);
CREATE INDEX idx_accounts_type ON accounts(type);
```

### 5. Journal Entries Table

```sql
CREATE TABLE journal_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    description TEXT,
    state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'pending_approval', 'approved', 'posted', 'cancelled')),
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

-- Indexes
CREATE INDEX idx_journal_entries_tenant ON journal_entries(tenant_id);
CREATE INDEX idx_journal_entries_state ON journal_entries(state);
CREATE INDEX idx_journal_entries_date ON journal_entries(date);
CREATE INDEX idx_journal_entries_created_by ON journal_entries(created_by);
CREATE INDEX idx_journal_entries_approved_by ON journal_entries(approved_by);
CREATE INDEX idx_journal_entries_posted_by ON journal_entries(posted_by);
```

### 6. Journal Line Items Table

```sql
CREATE TABLE journal_line_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    account_id UUID NOT NULL REFERENCES accounts(id),
    amount DECIMAL(15,2) NOT NULL CHECK (amount > 0),
    debit_credit TEXT NOT NULL CHECK (debit_credit IN ('debit', 'credit')),
    description TEXT,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_journal_line_items_journal_entry ON journal_line_items(journal_entry_id);
CREATE INDEX idx_journal_line_items_account ON journal_line_items(account_id);
CREATE INDEX idx_journal_line_items_sort ON journal_line_items(journal_entry_id, sort_order);
```

---

## Transaction and Business Schema

### 7. Transactions Table

```sql
CREATE TABLE transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    journal_entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    account_id UUID NOT NULL REFERENCES accounts(id),
    transaction_date DATE NOT NULL,
    amount DECIMAL(15,2) NOT NULL,
    debit_credit TEXT NOT NULL CHECK (debit_credit IN ('debit', 'credit')),
    batch_number TEXT,
    reference TEXT,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_transactions_tenant ON transactions(tenant_id);
CREATE INDEX idx_transactions_journal_entry ON transactions(journal_entry_id);
CREATE INDEX idx_transactions_account ON transactions(account_id);
CREATE INDEX idx_transactions_date ON transactions(transaction_date);
CREATE INDEX idx_transactions_batch ON transactions(batch_number);
CREATE INDEX idx_transactions_reference ON transactions(reference);
```

### 8. Invoices Table

```sql
CREATE TABLE invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    invoice_number TEXT NOT NULL,
    customer_id UUID NOT NULL REFERENCES customers(id),
    date DATE NOT NULL,
    due_date DATE NOT NULL,
    status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'partial', 'paid', 'cancelled')),
    subtotal DECIMAL(15,2) NOT NULL DEFAULT 0,
    tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    total_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    paid_amount DECIMAL(15,2) NOT NULL DEFAULT 0,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uk_invoices_tenant_number UNIQUE(tenant_id, invoice_number)
);

-- Indexes
CREATE INDEX idx_invoices_tenant ON invoices(tenant_id);
CREATE INDEX idx_invoices_customer ON invoices(customer_id);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_date ON invoices(date);
CREATE INDEX idx_invoices_due_date ON invoices(due_date);
CREATE INDEX idx_invoices_created_by ON invoices(created_by);
```

### 9. Invoice Line Items Table

```sql
CREATE TABLE invoice_line_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    item_description TEXT NOT NULL,
    quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
    unit_price DECIMAL(15,2) NOT NULL,
    total_amount DECIMAL(15,2) NOT NULL,
    tax_rate DECIMAL(5,2) DEFAULT 0,
    tax_amount DECIMAL(15,2) DEFAULT 0,
    sort_order INTEGER DEFAULT 0
);

-- Indexes
CREATE INDEX idx_invoice_line_items_invoice ON invoice_line_items(invoice_id);
CREATE INDEX idx_invoice_line_items_sort ON invoice_line_items(invoice_id, sort_order);
```

### 10. Customers Table

```sql
CREATE TABLE customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    address JSONB,
    credit_limit DECIMAL(15,2) DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uk_customers_tenant_code UNIQUE(tenant_id, code)
);

-- Indexes
CREATE INDEX idx_customers_tenant ON customers(tenant_id);
CREATE INDEX idx_customers_name ON customers(name);
CREATE INDEX idx_customers_email ON customers(email);
CREATE INDEX idx_customers_search ON customers USING gin(to_tsvector('english', name));
```

### 11. Suppliers Table

```sql
CREATE TABLE suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    address JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uk_suppliers_tenant_code UNIQUE(tenant_id, code)
);

-- Indexes
CREATE INDEX idx_suppliers_tenant ON suppliers(tenant_id);
CREATE INDEX idx_suppliers_name ON suppliers(name);
CREATE INDEX idx_suppliers_email ON suppliers(email);
```

---

## Supporting Tables

### 12. Audit Logs Table

```sql
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id),
    action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete', 'approve', 'post', 'cancel')),
    resource_type TEXT NOT NULL,
    resource_id UUID,
    old_values JSONB,
    new_values JSONB,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_audit_logs_tenant ON audit_logs(tenant_id);
CREATE INDEX idx_audit_logs_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX idx_audit_logs_action ON audit_logs(action);
CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at DESC);
```

### 13. Notifications Table

```sql
CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT DEFAULT 'info' CHECK (type IN ('info', 'warning', 'error', 'success')),
    is_read BOOLEAN DEFAULT false,
    data JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_notifications_tenant ON notifications(tenant_id);
CREATE INDEX idx_notifications_user ON notifications(user_id);
CREATE INDEX idx_notifications_read ON notifications(is_read);
CREATE INDEX idx_notifications_created_at ON notifications(created_at DESC);
```

### 14. System Settings Table

```sql
CREATE TABLE system_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    setting_key TEXT NOT NULL,
    setting_value TEXT,
    setting_type TEXT DEFAULT 'string' CHECK (setting_type IN ('string', 'number', 'boolean', 'json')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT uk_settings_tenant_key UNIQUE(tenant_id, setting_key)
);

-- Indexes
CREATE INDEX idx_system_settings_tenant ON system_settings(tenant_id);
CREATE INDEX idx_system_settings_key ON system_settings(setting_key);
```

---

## Views

### 15. Account Balances View

```sql
CREATE VIEW account_balances AS
SELECT
    a.id as account_id,
    a.tenant_id,
    a.account_code,
    a.name as account_name,
    a.type as account_type,
    COALESCE(SUM(
        CASE WHEN l.debit_credit = 'debit' THEN l.amount
             ELSE -l.amount
        END
    ), 0) as current_balance,
    a.opening_balance
FROM accounts a
LEFT JOIN journal_line_items l ON l.account_id = a.id
LEFT JOIN journal_entries j ON j.id = l.journal_entry_id
    AND j.state = 'posted'
GROUP BY a.id, a.tenant_id, a.account_code, a.name, a.type, a.opening_balance;
```

### 16. Tenant Summary View

```sql
CREATE VIEW tenant_summary AS
SELECT
    t.id as tenant_id,
    t.name,
    t.type,
    t.status,
    COUNT(DISTINCT u.id) as user_count,
    COUNT(DISTINCT a.id) as account_count,
    COUNT(DISTINCT je.id) as journal_entry_count,
    COUNT(DISTINCT i.id) as invoice_count,
    AVG(je.total_amount) as avg_journal_amount
FROM tenants t
LEFT JOIN users u ON u.tenant_id = t.id
LEFT JOIN accounts a ON a.tenant_id = t.id AND a.type = 'asset'
LEFT JOIN journal_entries je ON je.tenant_id = t.id AND je.state = 'posted'
LEFT JOIN invoices i ON i.tenant_id = t.id
GROUP BY t.id, t.name, t.type, t.status;
```

---

## Sequences

### Invoice Number Sequence

```sql
CREATE SEQUENCE invoice_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
```

---

## Constraints

### Tenant Data Integrity Constraint

```sql
-- Ensure tenant isolation across related operations
ALTER TABLE journal_line_items
ADD CONSTRAINT fk_jli_journal_entry_tenant
FOREIGN KEY (journal_entry_id)
REFERENCES journal_entries(id)
ON UPDATE CASCADE
ON DELETE CASCADE;
```

### Financial Integrity Constraints

```sql
-- Prevent modification of posted entries
CREATE OR REPLACE FUNCTION prevent_posted_modification()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.state = 'posted' AND (NEW.state != 'posted' OR NEW IS NULL) THEN
        RAISE EXCEPTION 'Cannot modify posted journal entry %', OLD.id
        USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entry_immutable
BEFORE UPDATE ON journal_entries
FOR EACH ROW
EXECUTE FUNCTION prevent_posted_modification();

-- Prevent deletion of posted entries
CREATE OR REPLACE FUNCTION prevent_posted_deletion()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Cannot delete journal entry %, only cancel', OLD.id
    USING ERRCODE = 'object_not_in_prerequisite_state';
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entry_deletion_block
BEFORE DELETE ON journal_entries
FOR EACH ROW
EXECUTE FUNCTION prevent_posted_deletion();
```

---

## Triggers

### Auto-update Timestamps

```sql
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_tenants_updated_at
    BEFORE UPDATE ON tenants
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();
```

### Account Balance Updates

```sql
CREATE OR REPLACE FUNCTION update_account_balance()
RETURNS TRIGGER AS $$
DECLARE
    old_balance DECIMAL(15,2);
    new_balance DECIMAL(15,2);
BEGIN
    SELECT a.balance INTO old_balance
    FROM accounts a
    WHERE a.id = NEW.account_id;

    IF TG_OP = 'INSERT' THEN
        IF NEW.debit_credit = 'debit' THEN
            new_balance = old_balance + NEW.amount;
        ELSE
            new_balance = old_balance - NEW.amount;
        END IF;

        UPDATE accounts
        SET balance = new_balance
        WHERE id = NEW.account_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trig_update_account_balance
    AFTER INSERT ON journal_line_items
    FOR EACH ROW
    EXECUTE FUNCTION update_account_balance();
```

### Audit Trail Trigger

```sql
CREATE OR REPLACE FUNCTION audit_changes()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO audit_logs (
            tenant_id, user_id, action, resource_type,
            resource_id, old_values, new_values
        ) VALUES (
            NEW.tenant_id,
            current_setting('app.user_id')::UUID,
            TG_OP,
            TG_TABLE_NAME,
            NEW.id,
            NULL,
            row_to_json(NEW)
        );
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO audit_logs (
            tenant_id, user_id, action, resource_type,
            resource_id, old_values, new_values
        ) VALUES (
            NEW.tenant_id,
            current_setting('app.user_id')::UUID,
            TG_OP,
            TG_TABLE_NAME,
            NEW.id,
            row_to_json(OLD),
            row_to_json(NEW)
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_users
    AFTER INSERT OR UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION audit_changes();

CREATE TRIGGER audit_tenants
    AFTER INSERT OR UPDATE ON tenants
    FOR EACH ROW
    EXECUTE FUNCTION audit_changes();

CREATE TRIGGER audit_journal_entries
    AFTER INSERT OR UPDATE ON journal_entries
    FOR EACH ROW
    EXECUTE FUNCTION audit_changes();

CREATE TRIGGER audit_transactions
    AFTER INSERT OR UPDATE ON transactions
    FOR EACH ROW
    EXECUTE FUNCTION audit_changes();

CREATE TRIGGER audit_invoices
    AFTER INSERT OR UPDATE ON invoices
    FOR EACH ROW
    EXECUTE FUNCTION audit_changes();
```

---

## Materialized Views

### Daily Account Balances

```sql
CREATE MATERIALIZED VIEW daily_account_balances AS
SELECT
    tenant_id,
    account_id,
    date_trunc('day', j.date) as balance_date,
    SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE 0 END) as daily_debits,
    SUM(CASE WHEN l.debit_credit = 'credit' THEN l.amount ELSE 0 END) as daily_credits,
    SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE -l.amount END) as net_change
FROM journal_entries j
JOIN journal_line_items l ON l.journal_entry_id = j.id
WHERE j.state = 'posted'
GROUP BY tenant_id, account_id, date_trunc('day', j.date);

CREATE INDEX idx_daily_balances_tenant_date ON daily_account_balances(tenant_id, balance_date DESC);
CREATE INDEX idx_daily_balances_account ON daily_account_balances(account_id);
```

### Monthly Financial Summary

```sql
CREATE MATERIALIZED VIEW monthly_financial_summary AS
SELECT
    tenant_id,
    date_trunc('month', j.date) as month,
    a.type as account_type,
    SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE 0 END) as total_debits,
    SUM(CASE WHEN l.debit_credit = 'credit' THEN l.amount ELSE 0 END) as total_credits,
    SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE -l.amount END) as net_balance
FROM journal_entries j
JOIN journal_line_items l ON l.journal_entry_id = j.id
JOIN accounts a ON a.id = l.account_id
WHERE j.state = 'posted'
GROUP BY tenant_id, date_trunc('month', j.date), a.type;

CREATE INDEX idx_monthly_summary_tenant_month ON monthly_financial_summary(tenant_id, month);
```

---

## Refresh Commands

```sql
-- Refresh materialized views
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_account_balances;
REFRESH MATERIALIZED VIEW CONCURRENTLY monthly_financial_summary;
```