-- +goose Up
-- 010_subscription_payment_unique_ref.sql
-- Prevents duplicate manual payment submissions for the same bank reference number
-- unless the previous submission was rejected.

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_payments_unique_ref
    ON subscription_payments(tenant_id, reference_number)
    WHERE reference_number <> '' AND status <> 'rejected';

-- +goose Down
DROP INDEX IF EXISTS idx_subscription_payments_unique_ref;
