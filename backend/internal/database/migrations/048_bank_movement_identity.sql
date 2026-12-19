-- +goose Up
ALTER TABLE bank_statement_lines
 ADD COLUMN matched_journal_id UUID REFERENCES journal_entries(id),
 ADD COLUMN matched_account_id UUID REFERENCES accounts(id);
-- Preserve only legacy matches that meet the new exact movement invariant.
WITH movements AS (
 SELECT t.id AS transaction_id,j.id AS journal_id,a.id AS account_id,
 SUM(CASE WHEN l.debit_credit='debit' THEN l.amount ELSE -l.amount END) AS amount,
 COUNT(*) OVER (PARTITION BY t.id) AS account_count
 FROM transactions t JOIN journal_entries j ON j.id=t.journal_entry_id AND j.tenant_id=t.tenant_id
 JOIN journal_line_items l ON l.journal_entry_id=j.id AND l.tenant_id=j.tenant_id
 JOIN accounts a ON a.id=l.account_id AND a.tenant_id=j.tenant_id
 JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id
 WHERE j.state='posted' AND c.type='asset' AND lower(a.name) LIKE '%bank%'
 GROUP BY t.id,j.id,a.id
), candidates AS (
 SELECT s.id,m.journal_id,m.account_id,
 ROW_NUMBER() OVER(PARTITION BY s.tenant_id,m.journal_id,m.account_id ORDER BY s.created_at,s.id) AS ordinal
 FROM bank_statement_lines s JOIN movements m ON m.transaction_id=s.matched_transaction_id
 WHERE s.status='matched' AND m.account_count=1 AND m.amount=CASE WHEN s.direction='credit' THEN s.amount ELSE -s.amount END
)
UPDATE bank_statement_lines s SET matched_journal_id=c.journal_id,matched_account_id=c.account_id
 FROM candidates c WHERE c.id=s.id AND c.ordinal=1;
-- Invalid or duplicate legacy matches require review; retain their old link.
UPDATE bank_statement_lines SET status='unmatched',reconciled_by=NULL,reconciled_at=NULL
 WHERE status='matched' AND matched_journal_id IS NULL;
CREATE UNIQUE INDEX bank_statement_unique_movement
 ON bank_statement_lines(tenant_id,matched_journal_id,matched_account_id)
 WHERE status='matched';
ALTER TABLE bank_statement_lines ADD CONSTRAINT bank_statement_match_identity
 CHECK(status<>'matched' OR (matched_journal_id IS NOT NULL AND matched_account_id IS NOT NULL));
-- +goose Down
ALTER TABLE bank_statement_lines DROP CONSTRAINT bank_statement_match_identity;
DROP INDEX bank_statement_unique_movement;
ALTER TABLE bank_statement_lines DROP COLUMN matched_journal_id,DROP COLUMN matched_account_id;
