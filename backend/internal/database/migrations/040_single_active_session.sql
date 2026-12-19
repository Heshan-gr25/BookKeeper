-- +goose Up
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS active_session_id UUID;

-- +goose Down
ALTER TABLE users
    DROP COLUMN IF EXISTS active_session_id;
