-- +goose Up
ALTER TABLE daily_cash_openings ADD COLUMN funding_journal_id UUID;
ALTER TABLE daily_cash_openings ADD CONSTRAINT daily_opening_funding_tenant_fk FOREIGN KEY (tenant_id,funding_journal_id) REFERENCES journal_entries(tenant_id,id);
CREATE UNIQUE INDEX daily_opening_funding_journal_unique ON daily_cash_openings(funding_journal_id) WHERE funding_journal_id IS NOT NULL;

-- +goose Down
DROP INDEX daily_opening_funding_journal_unique;
ALTER TABLE daily_cash_openings DROP COLUMN funding_journal_id;
