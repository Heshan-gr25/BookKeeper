-- +goose Up
-- 027_receipt_ownership.sql
-- Store immutable tenant ownership for uploaded subscription receipts.

CREATE TABLE IF NOT EXISTS subscription_receipts (
    filename    TEXT PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_receipts_tenant_id ON subscription_receipts (tenant_id);

ALTER TABLE subscription_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_receipts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscription_receipts_tenant_isolation ON subscription_receipts;
CREATE POLICY subscription_receipts_tenant_isolation ON subscription_receipts
    USING (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
        current_setting('app.identity_access', true) = 'on'
        OR tenant_id::text = NULLIF(current_setting('app.tenant_id', true), '')
    );

-- +goose Down
DROP TABLE IF EXISTS subscription_receipts;
