-- +goose Up
-- Customer/invoice records and transaction headers for the accounting modules.

-- Customer identity is shared inside a firm; branch-specific terms and activity live
-- in customer_branches. Cross-firm sharing is never permitted.
CREATE TABLE customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    firm_tenant_id UUID NOT NULL REFERENCES tenants(id),
    code TEXT NOT NULL CHECK (code = upper(trim(code)) AND code <> ''),
    name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 200),
    legal_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    address JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(address) = 'object'),
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    archived_at TIMESTAMPTZ,
    UNIQUE (firm_tenant_id, code),
    UNIQUE (firm_tenant_id, id)
);
CREATE INDEX idx_customers_firm_name ON customers(firm_tenant_id, name);

-- +goose StatementBegin
CREATE FUNCTION assert_customer_firm() RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = NEW.firm_tenant_id AND type = 'firm') THEN
        RAISE EXCEPTION 'customer master must belong to a firm' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE TRIGGER customers_firm_guard BEFORE INSERT OR UPDATE OF firm_tenant_id ON customers
    FOR EACH ROW EXECUTE FUNCTION assert_customer_firm();

CREATE TABLE customer_branches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    firm_tenant_id UUID NOT NULL,
    customer_id UUID NOT NULL,
    branch_code TEXT NOT NULL CHECK (branch_code = upper(trim(branch_code)) AND branch_code <> ''),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    credit_limit NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    payment_terms_days INTEGER NOT NULL DEFAULT 0 CHECK (payment_terms_days >= 0),
    receivable_account_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, customer_id),
    UNIQUE (tenant_id, branch_code),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (firm_tenant_id, customer_id) REFERENCES customers(firm_tenant_id, id),
    FOREIGN KEY (tenant_id, receivable_account_id) REFERENCES accounts(tenant_id, id)
);
CREATE INDEX idx_customer_branches_active ON customer_branches(tenant_id, is_active, branch_code);

-- +goose StatementBegin
CREATE FUNCTION assert_customer_branch_firm() RETURNS TRIGGER AS $$
DECLARE valid_scope BOOLEAN;
BEGIN
    WITH RECURSIVE ancestors(id, parent_id, type) AS (
        SELECT id, parent_id, type FROM tenants WHERE id = NEW.tenant_id
        UNION
        SELECT p.id, p.parent_id, p.type FROM tenants p JOIN ancestors a ON p.id = a.parent_id
    )
    SELECT EXISTS (SELECT 1 FROM tenants WHERE id = NEW.tenant_id AND type = 'branch')
       AND EXISTS (SELECT 1 FROM tenants WHERE id = NEW.firm_tenant_id AND type = 'firm')
       AND EXISTS (SELECT 1 FROM ancestors WHERE id = NEW.firm_tenant_id AND type = 'firm')
      INTO valid_scope;
    IF NOT valid_scope THEN
        RAISE EXCEPTION 'customer branch must belong to the customer firm' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE TRIGGER customer_branches_firm_guard
    BEFORE INSERT OR UPDATE OF tenant_id, firm_tenant_id ON customer_branches
    FOR EACH ROW EXECUTE FUNCTION assert_customer_branch_firm();

ALTER TABLE users ADD CONSTRAINT uk_users_tenant_id UNIQUE (tenant_id, id);

CREATE TABLE invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    invoice_number TEXT NOT NULL CHECK (char_length(trim(invoice_number)) BETWEEN 1 AND 50),
    customer_id UUID NOT NULL,
    invoice_date DATE NOT NULL,
    due_date DATE NOT NULL CHECK (due_date >= invoice_date),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'partial', 'paid', 'cancelled')),
    subtotal NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    tax_amount NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (total_amount = subtotal + tax_amount),
    paid_amount NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (paid_amount BETWEEN 0 AND total_amount),
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, invoice_number),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer_branches(tenant_id, customer_id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);
CREATE INDEX idx_invoices_tenant_status ON invoices(tenant_id, status, invoice_date DESC);
CREATE INDEX idx_invoices_customer_date ON invoices(tenant_id, customer_id, invoice_date DESC);
CREATE INDEX idx_invoices_due_date ON invoices(tenant_id, due_date) WHERE status IN ('sent', 'partial');

CREATE TABLE invoice_line_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    invoice_id UUID NOT NULL,
    item_description TEXT NOT NULL CHECK (char_length(trim(item_description)) BETWEEN 1 AND 500),
    quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(15,2) NOT NULL CHECK (unit_price >= 0),
    discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    line_total NUMERIC(15,2) NOT NULL CHECK (line_total = round(quantity * unit_price, 2) - discount_amount),
    tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0),
    tax_amount NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (discount_amount <= round(quantity * unit_price, 2)),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices(tenant_id, id) ON DELETE CASCADE,
    UNIQUE (invoice_id, sort_order)
);
CREATE INDEX idx_invoice_lines_invoice ON invoice_line_items(tenant_id, invoice_id, sort_order);

CREATE TABLE invoice_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    invoice_id UUID NOT NULL,
    journal_entry_id UUID NOT NULL,
    payment_date DATE NOT NULL,
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other')),
    reference TEXT NOT NULL DEFAULT '',
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices(tenant_id, id),
    FOREIGN KEY (tenant_id, journal_entry_id) REFERENCES journal_entries(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, journal_entry_id)
);
CREATE INDEX idx_invoice_payments_invoice_date ON invoice_payments(tenant_id, invoice_id, payment_date DESC);

CREATE TABLE invoice_payment_reversals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    invoice_payment_id UUID NOT NULL,
    journal_entry_id UUID NOT NULL,
    reversal_date DATE NOT NULL,
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL CHECK (char_length(trim(reason)) BETWEEN 1 AND 500),
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, invoice_payment_id) REFERENCES invoice_payments(tenant_id, id),
    FOREIGN KEY (tenant_id, journal_entry_id) REFERENCES journal_entries(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    UNIQUE (tenant_id, journal_entry_id)
);
CREATE INDEX idx_invoice_payment_reversals_payment ON invoice_payment_reversals(tenant_id, invoice_payment_id);

-- +goose StatementBegin
CREATE FUNCTION assert_invoice_totals() RETURNS TRIGGER AS $$
DECLARE invoice_id_value UUID; invoice_tenant_id UUID; head_subtotal NUMERIC(15,2); head_tax NUMERIC(15,2);
        line_subtotal NUMERIC(15,2); line_tax NUMERIC(15,2); line_count INTEGER;
BEGIN
    IF TG_TABLE_NAME = 'invoices' THEN
        invoice_id_value := NEW.id; invoice_tenant_id := NEW.tenant_id;
    ELSIF TG_OP = 'DELETE' THEN
        invoice_id_value := OLD.invoice_id; invoice_tenant_id := OLD.tenant_id;
    ELSE
        invoice_id_value := NEW.invoice_id; invoice_tenant_id := NEW.tenant_id;
    END IF;
    SELECT subtotal, tax_amount INTO head_subtotal, head_tax FROM invoices
      WHERE id = invoice_id_value AND tenant_id = invoice_tenant_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT COALESCE(SUM(line_total), 0), COALESCE(SUM(tax_amount), 0), COUNT(*)
      INTO line_subtotal, line_tax, line_count FROM invoice_line_items
      WHERE tenant_id = invoice_tenant_id AND invoice_id = invoice_id_value;
    IF line_count = 0 OR line_subtotal <> head_subtotal OR line_tax <> head_tax THEN
        RAISE EXCEPTION 'invoice header totals do not match invoice lines' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER invoice_totals_header AFTER INSERT OR UPDATE OF subtotal, tax_amount ON invoices
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_invoice_totals();
CREATE CONSTRAINT TRIGGER invoice_totals_lines AFTER INSERT OR UPDATE OR DELETE ON invoice_line_items
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_invoice_totals();

-- +goose StatementBegin
CREATE FUNCTION assert_invoice_paid_total() RETURNS TRIGGER AS $$
DECLARE invoice_id_value UUID; invoice_tenant_id UUID; header_paid NUMERIC(15,2);
        payment_total NUMERIC(15,2); bad_entry BOOLEAN; bad_reversal BOOLEAN;
BEGIN
    IF TG_TABLE_NAME = 'invoices' THEN
        invoice_id_value := NEW.id; invoice_tenant_id := NEW.tenant_id;
    ELSIF TG_OP = 'DELETE' THEN
        invoice_id_value := OLD.invoice_id; invoice_tenant_id := OLD.tenant_id;
    ELSIF TG_TABLE_NAME = 'invoice_payment_reversals' THEN
        invoice_id_value := (SELECT invoice_id FROM invoice_payments WHERE tenant_id = NEW.tenant_id AND id = NEW.invoice_payment_id);
        invoice_tenant_id := NEW.tenant_id;
    ELSE
        invoice_id_value := NEW.invoice_id; invoice_tenant_id := NEW.tenant_id;
    END IF;
    SELECT paid_amount INTO header_paid FROM invoices WHERE tenant_id = invoice_tenant_id AND id = invoice_id_value;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT
        (SELECT COALESCE(SUM(p.amount), 0) FROM invoice_payments p
         WHERE p.tenant_id = invoice_tenant_id AND p.invoice_id = invoice_id_value)
        -
        (SELECT COALESCE(SUM(r.amount), 0) FROM invoice_payment_reversals r
         JOIN invoice_payments p ON p.tenant_id = r.tenant_id AND p.id = r.invoice_payment_id
         WHERE p.tenant_id = invoice_tenant_id AND p.invoice_id = invoice_id_value)
      INTO payment_total;
    SELECT EXISTS (
        SELECT 1 FROM invoice_payments p JOIN journal_entries j ON j.tenant_id = p.tenant_id AND j.id = p.journal_entry_id
        WHERE p.tenant_id = invoice_tenant_id AND p.invoice_id = invoice_id_value AND j.state <> 'posted'
    ) OR EXISTS (
        SELECT 1 FROM invoice_payment_reversals r
        JOIN invoice_payments p ON p.tenant_id = r.tenant_id AND p.id = r.invoice_payment_id
        JOIN journal_entries j ON j.tenant_id = r.tenant_id AND j.id = r.journal_entry_id
        WHERE p.tenant_id = invoice_tenant_id AND p.invoice_id = invoice_id_value AND j.state <> 'posted'
    ) INTO bad_entry;
    SELECT EXISTS (
        SELECT 1 FROM invoice_payments p
        LEFT JOIN (SELECT tenant_id, invoice_payment_id, SUM(amount) amount FROM invoice_payment_reversals GROUP BY tenant_id, invoice_payment_id) r
          ON r.tenant_id = p.tenant_id AND r.invoice_payment_id = p.id
        WHERE p.tenant_id = invoice_tenant_id AND p.invoice_id = invoice_id_value AND COALESCE(r.amount, 0) > p.amount
    ) INTO bad_reversal;
    IF header_paid <> payment_total OR bad_entry OR bad_reversal THEN
        RAISE EXCEPTION 'invoice paid amount must equal posted payments less posted reversals' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER invoice_paid_header AFTER INSERT OR UPDATE OF paid_amount ON invoices
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_invoice_paid_total();
CREATE CONSTRAINT TRIGGER invoice_paid_payment AFTER INSERT OR UPDATE OR DELETE ON invoice_payments
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_invoice_paid_total();
CREATE CONSTRAINT TRIGGER invoice_paid_reversal AFTER INSERT OR UPDATE OR DELETE ON invoice_payment_reversals
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_invoice_paid_total();

-- Transaction records are searchable journal transaction headers; ledger values stay
-- in journal_line_items. This table permits multiple operational rows per journal.
CREATE TABLE transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    journal_entry_id UUID NOT NULL,
    transaction_date DATE NOT NULL,
    batch_number TEXT NOT NULL,
    reference TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, journal_entry_id) REFERENCES journal_entries(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_transactions_tenant_date ON transactions(tenant_id, transaction_date DESC);
CREATE INDEX idx_transactions_journal ON transactions(tenant_id, journal_entry_id);
CREATE INDEX idx_transactions_batch ON transactions(tenant_id, batch_number);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY customers_select_firm_or_linked_branch ON customers FOR SELECT USING (
    (firm_tenant_id::text = current_setting('app.tenant_id', true)
      AND current_setting('app.tenant_id', true) = current_setting('app.firm_tenant_id', true))
    OR EXISTS (
        SELECT 1 FROM customer_branches cb WHERE cb.customer_id = customers.id
          AND cb.firm_tenant_id = customers.firm_tenant_id
          AND cb.tenant_id::text = current_setting('app.tenant_id', true)
    )
);
CREATE POLICY customers_insert ON customers FOR INSERT WITH CHECK (
    firm_tenant_id::text = current_setting('app.firm_tenant_id', true)
    AND EXISTS (SELECT 1 FROM users u WHERE u.id::text = current_setting('app.user_id', true)
      AND u.tenant_id::text = current_setting('app.tenant_id', true)
      AND u.role IN ('firm_admin', 'branch_admin', 'salesperson'))
);
CREATE POLICY customers_update ON customers FOR UPDATE USING (
    firm_tenant_id::text = current_setting('app.firm_tenant_id', true)
    AND EXISTS (SELECT 1 FROM users u WHERE u.id::text = current_setting('app.user_id', true)
      AND u.tenant_id::text = current_setting('app.tenant_id', true)
      AND u.role IN ('firm_admin', 'branch_admin', 'salesperson'))
    AND (
      current_setting('app.tenant_id', true) = current_setting('app.firm_tenant_id', true)
      OR EXISTS (SELECT 1 FROM customer_branches cb WHERE cb.customer_id = customers.id
        AND cb.firm_tenant_id = customers.firm_tenant_id
        AND cb.tenant_id::text = current_setting('app.tenant_id', true))
    )
) WITH CHECK (firm_tenant_id::text = current_setting('app.firm_tenant_id', true));

ALTER TABLE customer_branches ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_branches_tenant ON customer_branches USING (
    tenant_id::text = current_setting('app.tenant_id', true)
    OR (firm_tenant_id::text = current_setting('app.firm_tenant_id', true)
      AND current_setting('app.tenant_id', true) = current_setting('app.firm_tenant_id', true))
) WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

-- +goose StatementBegin
DO $$ DECLARE tbl TEXT; BEGIN
    FOREACH tbl IN ARRAY ARRAY['invoices','invoice_line_items','invoice_payments','invoice_payment_reversals','transactions'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('CREATE POLICY %I ON %I USING (tenant_id::text = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id::text = current_setting(''app.tenant_id'', true))', tbl || '_tenant', tbl);
    END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP TABLE IF EXISTS invoice_line_items;
DROP TABLE IF EXISTS invoice_payment_reversals;
DROP TABLE IF EXISTS invoice_payments;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS transactions;
DROP TABLE IF EXISTS customer_branches;
DROP TABLE IF EXISTS customers;
ALTER TABLE users DROP CONSTRAINT IF EXISTS uk_users_tenant_id;
DROP FUNCTION IF EXISTS assert_customer_branch_firm();
DROP FUNCTION IF EXISTS assert_customer_firm();
DROP FUNCTION IF EXISTS assert_invoice_totals();
DROP FUNCTION IF EXISTS assert_invoice_paid_total();
