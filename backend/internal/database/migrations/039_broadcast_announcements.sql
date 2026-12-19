-- +goose Up
CREATE TABLE IF NOT EXISTS announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sender_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_email TEXT NOT NULL DEFAULT '',
    sender_role TEXT NOT NULL,
    target_mode TEXT NOT NULL DEFAULT 'scope_all' CHECK (target_mode IN ('scope_all', 'tenants', 'users')),
    target_summary TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'announcement',
    severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'success', 'warning', 'critical')),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    link_url TEXT NOT NULL DEFAULT '',
    send_email BOOLEAN NOT NULL DEFAULT FALSE,
    pin_banner BOOLEAN NOT NULL DEFAULT FALSE,
    require_ack BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ,
    recipient_count INT NOT NULL DEFAULT 0,
    email_sent_count INT NOT NULL DEFAULT 0,
    email_failed_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_announcements_sender_created
    ON announcements (sender_tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS announcement_receipts (
    announcement_id UUID NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    read_at TIMESTAMPTZ,
    acknowledged_at TIMESTAMPTZ,
    email_status TEXT NOT NULL DEFAULT 'skipped' CHECK (email_status IN ('skipped', 'sent', 'failed')),
    PRIMARY KEY (announcement_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_announcement_receipts_user_ack
    ON announcement_receipts (user_id, acknowledged_at);

-- +goose Down
DROP TABLE IF EXISTS announcement_receipts;
DROP TABLE IF EXISTS announcements;
