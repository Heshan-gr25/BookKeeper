-- +goose Up
-- Reconcile local databases whose versions 23-26 described branch governance
-- instead of the develop migrations. Safe for databases already on develop.
-- Tax-inclusive prices include the tax in the gross amount. Keep the existing
-- exclusive-tax invariant while supporting the service's inclusive calculation.
-- Migration 008 declared this check inline, so PostgreSQL generated its name.
-- Locate precisely the known old formula; never guess a constraint name or drop
-- a different accounting guard. An unexpected pre-existing schema must fail.
-- +goose StatementBegin
DO $legacy_invoice_line_total$
DECLARE
    matching_names name[];
BEGIN
    SELECT array_agg(c.conname ORDER BY c.conname)
    INTO matching_names
    FROM pg_catalog.pg_constraint AS c
    WHERE c.conrelid = 'public.invoice_line_items'::regclass
      AND c.contype = 'c'
      AND (
          SELECT array_agg(a.attname::text ORDER BY a.attname::text)
          FROM pg_catalog.pg_attribute AS a
          WHERE a.attrelid = c.conrelid
            AND a.attnum = ANY(c.conkey)
      ) = ARRAY['discount_amount', 'line_total', 'quantity', 'unit_price']::text[]
      AND regexp_replace(pg_catalog.pg_get_expr(c.conbin, c.conrelid),
          '[[:space:]()]', '', 'g') =
          'line_total=roundquantity*unit_price,2-discount_amount';

    IF COALESCE(cardinality(matching_names), 0) = 0 AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.invoice_line_items'::regclass
          AND conname = 'invoice_line_items_line_total_check'
          AND regexp_replace(pg_catalog.pg_get_expr(conbin, conrelid), '[[:space:]()]', '', 'g') LIKE '%tax_inclusive%'
    ) THEN
        RETURN;
    END IF;
    IF COALESCE(cardinality(matching_names), 0) <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one legacy invoice line-total check, found %',
            COALESCE(cardinality(matching_names), 0);
    END IF;

    EXECUTE format('ALTER TABLE public.invoice_line_items DROP CONSTRAINT %I',
        matching_names[1]);
    ALTER TABLE invoice_line_items ADD CONSTRAINT invoice_line_items_line_total_check
        CHECK (line_total >= 0 AND line_total =
            round(quantity * unit_price, 2) - discount_amount
            - CASE WHEN tax_inclusive THEN tax_amount ELSE 0 END);
END;
$legacy_invoice_line_total$;
-- +goose StatementEnd

-- 026_rls_hardening.sql
-- Remove fail-open (app.tenant_id IS NULL OR = '') RLS bypasses across tenant tables,
-- require explicit app.tenant_id or authorized app.identity_access = 'on',
-- and enforce FORCE ROW LEVEL SECURITY.

DROP POLICY IF EXISTS refresh_tokens_tenant_isolation ON refresh_tokens;
CREATE POLICY refresh_tokens_tenant_isolation ON refresh_tokens
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE refresh_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS password_reset_tokens_tenant_isolation ON password_reset_tokens;
CREATE POLICY password_reset_tokens_tenant_isolation ON password_reset_tokens
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE password_reset_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscriptions_tenant_isolation ON subscriptions;
CREATE POLICY subscriptions_tenant_isolation ON subscriptions
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscription_payments_tenant_isolation ON subscription_payments;
CREATE POLICY subscription_payments_tenant_isolation ON subscription_payments
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE subscription_payments FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS approval_requests_tenant_isolation ON approval_requests;
CREATE POLICY approval_requests_tenant_isolation ON approval_requests
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE approval_requests FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_logs_tenant_isolation ON audit_logs;
CREATE POLICY audit_logs_tenant_isolation ON audit_logs
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS accounts_tenant_isolation ON accounts;
CREATE POLICY accounts_tenant_isolation ON accounts
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS journal_entries_tenant_isolation ON journal_entries;
CREATE POLICY journal_entries_tenant_isolation ON journal_entries
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE journal_entries FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS invoices_tenant_isolation ON invoices;
CREATE POLICY invoices_tenant_isolation ON invoices
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE users FORCE ROW LEVEL SECURITY;


-- The shared trigger returns NEW for journal headers. On DELETE this is NULL
-- and silently skips deletion, so only invoke it for protected headers.
DROP TRIGGER journal_entries_immutable ON journal_entries;
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
    FOR EACH ROW WHEN (OLD.state = 'posted')
    EXECUTE FUNCTION prevent_posted_journal_mutation();


-- +goose Down
-- Keep reconciled accounting constraints and tenant protections on rollback.
