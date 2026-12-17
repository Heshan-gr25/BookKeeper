-- +goose Up
ALTER TABLE customer_branches ALTER COLUMN credit_limit DROP NOT NULL;
ALTER TABLE customer_branches ALTER COLUMN credit_limit DROP DEFAULT;
-- Legacy zero meant uncapped. Preserve that behavior; future explicit zero disallows credit.
-- The migration runs atomically under DDL lock; let the table owner migrate all tenants.
ALTER TABLE customer_branches NO FORCE ROW LEVEL SECURITY;
UPDATE customer_branches SET credit_limit = NULL WHERE credit_limit = 0;
ALTER TABLE customer_branches FORCE ROW LEVEL SECURITY;

-- +goose Down
-- Rollback necessarily collapses uncapped and zero-limit distinctions to legacy zero.
ALTER TABLE customer_branches NO FORCE ROW LEVEL SECURITY;
UPDATE customer_branches SET credit_limit = 0 WHERE credit_limit IS NULL;
ALTER TABLE customer_branches FORCE ROW LEVEL SECURITY;
ALTER TABLE customer_branches ALTER COLUMN credit_limit SET DEFAULT 0;
ALTER TABLE customer_branches ALTER COLUMN credit_limit SET NOT NULL;
