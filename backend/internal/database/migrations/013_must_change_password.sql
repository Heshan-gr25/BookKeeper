-- +goose Up
-- 013_must_change_password.sql
-- Enforces forced password change on first login after admin creation or password reset.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

-- +goose Down
ALTER TABLE users
    DROP COLUMN IF EXISTS must_change_password;
