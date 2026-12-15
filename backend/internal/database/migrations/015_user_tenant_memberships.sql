-- +goose Up
-- 015_user_tenant_memberships.sql
-- Many-to-many user-to-branch/business memberships enabling multi-branch accountants and auditors.

CREATE TABLE IF NOT EXISTS user_tenant_memberships (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'viewer',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, tenant_id)
);

CREATE INDEX IF NOT EXISTS idx_user_tenant_memberships_tenant ON user_tenant_memberships(tenant_id);

-- Seed existing primary user->tenant assignments idempotently.
INSERT INTO user_tenant_memberships (user_id, tenant_id, role)
SELECT id, tenant_id, role FROM users
ON CONFLICT (user_id, tenant_id) DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS user_tenant_memberships;
