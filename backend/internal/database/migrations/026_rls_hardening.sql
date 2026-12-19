-- +goose Up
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

-- +goose Down
-- Retain tenant isolation when rolling back this schema version.
