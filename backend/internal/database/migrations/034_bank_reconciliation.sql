-- +goose Up
-- Branch Bank Reconciliation: imported/manual bank statement lines matched to Bank Book transactions.

CREATE TABLE IF NOT EXISTS bank_statement_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    statement_date DATE NOT NULL,
    description TEXT NOT NULL,
    reference TEXT NOT NULL DEFAULT '',
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
    status TEXT NOT NULL DEFAULT 'unmatched' CHECK (status IN ('unmatched', 'matched', 'excluded')),
    matched_transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    reconciled_by UUID REFERENCES users(id),
    reconciled_at TIMESTAMPTZ,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bank_statement_lines_tenant_date
    ON bank_statement_lines(tenant_id, statement_date DESC, created_at DESC);

ALTER TABLE bank_statement_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bank_statement_lines_tenant_isolation ON bank_statement_lines;
CREATE POLICY bank_statement_lines_tenant_isolation ON bank_statement_lines
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- +goose Down
DROP TABLE IF EXISTS bank_statement_lines;
