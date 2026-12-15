-- +goose Up
-- 014_mfa_totp.sql
-- Adds TOTP 2FA (RFC 6238) columns on users for high-privilege accounts (product_owner, firm_admin, business_owner).

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS mfa_secret TEXT NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE users
    DROP COLUMN IF EXISTS mfa_secret,
    DROP COLUMN IF EXISTS mfa_enabled;
