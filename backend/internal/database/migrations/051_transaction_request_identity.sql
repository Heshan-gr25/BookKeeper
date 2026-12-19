-- +goose Up
ALTER TABLE transactions ADD COLUMN request_id uuid, ADD COLUMN request_payload jsonb;
CREATE UNIQUE INDEX transactions_request_identity ON transactions(tenant_id,request_id) WHERE request_id IS NOT NULL;
-- +goose Down
DROP INDEX transactions_request_identity;
ALTER TABLE transactions DROP COLUMN request_id, DROP COLUMN request_payload;
