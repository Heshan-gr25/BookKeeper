-- +goose Up
ALTER TABLE branch_workflow_settings
 ADD COLUMN keep_manual_journal_drafts BOOLEAN NOT NULL DEFAULT TRUE,
 ADD COLUMN keep_transaction_drafts BOOLEAN NOT NULL DEFAULT FALSE;
-- +goose Down
ALTER TABLE branch_workflow_settings DROP COLUMN keep_manual_journal_drafts, DROP COLUMN keep_transaction_drafts;
