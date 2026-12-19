-- +goose Up
-- Practical branch/business/firm operational controls on governance_policies.

ALTER TABLE governance_policies
    ADD COLUMN IF NOT EXISTS period_lock_date DATE,
    ADD COLUMN IF NOT EXISTS petty_cash_voucher_cap_lkr NUMERIC(15,2) NOT NULL DEFAULT 10000.00 CHECK (petty_cash_voucher_cap_lkr >= 0),
    ADD COLUMN IF NOT EXISTS max_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 5.00 CHECK (max_discount_percent >= 0 AND max_discount_percent <= 100),
    ADD COLUMN IF NOT EXISTS enforce_credit_limit BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS cash_variance_tolerance_lkr NUMERIC(15,2) NOT NULL DEFAULT 500.00 CHECK (cash_variance_tolerance_lkr >= 0);

-- +goose Down
ALTER TABLE governance_policies
    DROP COLUMN IF EXISTS cash_variance_tolerance_lkr,
    DROP COLUMN IF EXISTS enforce_credit_limit,
    DROP COLUMN IF EXISTS max_discount_percent,
    DROP COLUMN IF EXISTS petty_cash_voucher_cap_lkr,
    DROP COLUMN IF EXISTS period_lock_date;
