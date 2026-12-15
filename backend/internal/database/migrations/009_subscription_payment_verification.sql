-- +goose Up
-- 009_subscription_payment_verification.sql
-- Adds 2-step manual payment verification lifecycle (pending -> verified | rejected)
-- and reviewer audit columns to subscription_payments.

ALTER TABLE subscription_payments
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'verified'
        CHECK (status IN ('pending', 'verified', 'rejected')),
    ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_subscription_payments_tenant_status
    ON subscription_payments(tenant_id, status, created_at DESC);

-- +goose Down
DROP INDEX IF EXISTS idx_subscription_payments_tenant_status;
ALTER TABLE subscription_payments
    DROP COLUMN IF EXISTS rejection_reason,
    DROP COLUMN IF EXISTS verified_at,
    DROP COLUMN IF EXISTS verified_by,
    DROP COLUMN IF EXISTS status;
