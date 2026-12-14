-- +goose Up
-- Core branch accounting schema: chart of accounts, books, journals and lines.

CREATE TABLE chart_of_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    parent_id UUID,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense', 'cogs')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, parent_id) REFERENCES chart_of_accounts(tenant_id, id)
);
CREATE INDEX idx_chart_of_accounts_tenant_type ON chart_of_accounts(tenant_id, type, code);

CREATE TABLE accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    chart_account_id UUID NOT NULL,
    account_code TEXT NOT NULL,
    name TEXT NOT NULL,
    opening_balance NUMERIC(15,2) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, account_code),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, chart_account_id) REFERENCES chart_of_accounts(tenant_id, id)
);
CREATE INDEX idx_accounts_tenant_active ON accounts(tenant_id, is_active, account_code);

CREATE TABLE accounting_books (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    book_type TEXT NOT NULL CHECK (book_type IN ('cash', 'sales', 'petty_cash', 'bank')),
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, book_type),
    UNIQUE (tenant_id, id)
);

-- Every branch starts with the four required books. The tenant key is used as the
-- branch accounting scope throughout this phase of the schema.
-- +goose StatementBegin
CREATE FUNCTION create_default_accounting_books() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.type = 'branch' THEN
        INSERT INTO accounting_books (tenant_id, book_type, name) VALUES
            (NEW.id, 'cash', 'Cash Book'),
            (NEW.id, 'sales', 'Sales Book'),
            (NEW.id, 'petty_cash', 'Petty Cash Book'),
            (NEW.id, 'bank', 'Bank Book')
        ON CONFLICT (tenant_id, book_type) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE TRIGGER tenants_create_accounting_books AFTER INSERT ON tenants
    FOR EACH ROW EXECUTE FUNCTION create_default_accounting_books();

CREATE TABLE journal_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    book_id UUID NOT NULL,
    entry_date DATE NOT NULL,
    reference TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL CHECK (char_length(description) BETWEEN 1 AND 500),
    state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'pending_approval', 'approved', 'posted', 'cancelled')),
    created_by UUID NOT NULL REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    posted_by UUID REFERENCES users(id),
    reversal_of UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_at TIMESTAMPTZ,
    posted_at TIMESTAMPTZ,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, book_id) REFERENCES accounting_books(tenant_id, id),
    FOREIGN KEY (tenant_id, reversal_of) REFERENCES journal_entries(tenant_id, id)
);
CREATE UNIQUE INDEX idx_journal_entries_tenant_reference ON journal_entries(tenant_id, reference) WHERE reference <> '' AND state <> 'cancelled';
CREATE INDEX idx_journal_entries_tenant_date ON journal_entries(tenant_id, entry_date DESC, created_at DESC);
CREATE INDEX idx_journal_entries_tenant_state ON journal_entries(tenant_id, state, created_at DESC);

CREATE TABLE journal_line_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    journal_entry_id UUID NOT NULL,
    account_id UUID NOT NULL,
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    debit_credit TEXT NOT NULL CHECK (debit_credit IN ('debit', 'credit')),
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, journal_entry_id) REFERENCES journal_entries(tenant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id, account_id) REFERENCES accounts(tenant_id, id),
    UNIQUE (journal_entry_id, sort_order)
);
CREATE INDEX idx_journal_lines_entry ON journal_line_items(tenant_id, journal_entry_id, sort_order);
CREATE INDEX idx_journal_lines_account ON journal_line_items(tenant_id, account_id);

-- Final guard for posting: draft entries may be saved incomplete, but every entry must balance
-- before it can enter approval or be posted. Deferred checks allow header and lines in one tx.
-- +goose StatementBegin
CREATE FUNCTION assert_journal_entry_balanced() RETURNS TRIGGER AS $$
DECLARE
    entry_id UUID;
    entry_state TEXT;
    debit_total NUMERIC(15,2);
    credit_total NUMERIC(15,2);
    line_count INTEGER;
BEGIN
    IF TG_TABLE_NAME = 'journal_entries' THEN
        entry_id := NEW.id;
    ELSIF TG_OP = 'DELETE' THEN
        entry_id := OLD.journal_entry_id;
    ELSE
        entry_id := NEW.journal_entry_id;
    END IF;
    SELECT state INTO entry_state FROM journal_entries WHERE id = entry_id;
    IF entry_state IN ('pending_approval', 'approved', 'posted') THEN
        SELECT COALESCE(SUM(amount) FILTER (WHERE debit_credit = 'debit'), 0),
               COALESCE(SUM(amount) FILTER (WHERE debit_credit = 'credit'), 0), COUNT(*)
          INTO debit_total, credit_total, line_count
          FROM journal_line_items WHERE journal_entry_id = entry_id;
        IF line_count < 2 OR debit_total <> credit_total THEN
            RAISE EXCEPTION 'journal entry % must have at least two balanced lines (debits %, credits %)', entry_id, debit_total, credit_total
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER journal_entry_balance_header
    AFTER INSERT OR UPDATE OF state ON journal_entries DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();
CREATE CONSTRAINT TRIGGER journal_entry_balance_lines
    AFTER INSERT OR UPDATE OR DELETE ON journal_line_items DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();

-- +goose StatementBegin
CREATE FUNCTION prevent_posted_journal_mutation() RETURNS TRIGGER AS $$
DECLARE
    parent_id UUID;
    parent_state TEXT;
BEGIN
    IF TG_TABLE_NAME = 'journal_entries' THEN
        IF OLD.state = 'posted' THEN
            RAISE EXCEPTION 'posted journal entries are immutable; create a reversal' USING ERRCODE = 'object_not_in_prerequisite_state';
        END IF;
        RETURN NEW;
    END IF;
    parent_id := COALESCE(OLD.journal_entry_id, NEW.journal_entry_id);
    SELECT state INTO parent_state FROM journal_entries WHERE id = parent_id;
    IF parent_state = 'posted' THEN
        RAISE EXCEPTION 'lines of posted journal entries are immutable; create a reversal' USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION prevent_posted_journal_mutation();
CREATE TRIGGER journal_lines_immutable BEFORE UPDATE OR DELETE ON journal_line_items
    FOR EACH ROW EXECUTE FUNCTION prevent_posted_journal_mutation();

-- +goose StatementBegin
DO $$
DECLARE tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['chart_of_accounts','accounts','accounting_books','journal_entries','journal_line_items'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('CREATE POLICY %I ON %I USING (tenant_id::text = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id::text = current_setting(''app.tenant_id'', true))', tbl || '_tenant_isolation', tbl);
    END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER IF EXISTS tenants_create_accounting_books ON tenants;
DROP TABLE IF EXISTS journal_line_items;
DROP TABLE IF EXISTS journal_entries;
DROP TABLE IF EXISTS accounting_books;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS chart_of_accounts;
DROP FUNCTION IF EXISTS create_default_accounting_books();
DROP FUNCTION IF EXISTS prevent_posted_journal_mutation();
DROP FUNCTION IF EXISTS assert_journal_entry_balanced();
