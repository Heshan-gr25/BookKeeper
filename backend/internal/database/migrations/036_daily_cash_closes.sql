-- +goose Up
-- +goose StatementBegin
CREATE TABLE IF NOT EXISTS daily_cash_closes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    close_date DATE NOT NULL,
    opening_cash NUMERIC(15,2) NOT NULL DEFAULT 0,
    cash_inflows NUMERIC(15,2) NOT NULL DEFAULT 0,
    cash_outflows NUMERIC(15,2) NOT NULL DEFAULT 0,
    expected_cash NUMERIC(15,2) NOT NULL DEFAULT 0,
    counted_cash NUMERIC(15,2) NOT NULL DEFAULT 0,
    variance NUMERIC(15,2) NOT NULL DEFAULT 0,
    tolerance_lkr NUMERIC(15,2) NOT NULL DEFAULT 500.00,
    status TEXT NOT NULL DEFAULT 'closed',
    notes TEXT NOT NULL DEFAULT '',
    closed_by UUID NOT NULL REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, close_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_cash_closes_tenant_date
    ON daily_cash_closes (tenant_id, close_date DESC);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        GRANT SELECT, INSERT, UPDATE ON daily_cash_closes TO app_runtime;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS daily_cash_closes;
-- +goose StatementEnd
