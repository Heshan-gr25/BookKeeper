-- +goose Up
-- 016_platform_settings.sql
-- Global platform settings, maintenance mode, broadcast banner, and backup timestamp.

CREATE TABLE IF NOT EXISTS platform_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    default_vat_percent DECIMAL(5,2) NOT NULL DEFAULT 15.00 CHECK (default_vat_percent >= 0 AND default_vat_percent <= 100),
    default_billing_days INTEGER NOT NULL DEFAULT 30 CHECK (default_billing_days > 0),
    maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
    maintenance_message TEXT NOT NULL DEFAULT '',
    broadcast_banner TEXT NOT NULL DEFAULT '',
    last_backup_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO platform_settings (id, default_vat_percent, default_billing_days, maintenance_mode)
VALUES (1, 15.00, 30, FALSE)
ON CONFLICT (id) DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS platform_settings;
