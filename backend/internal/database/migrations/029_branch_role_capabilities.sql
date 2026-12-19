-- +goose Up
-- Branch-level role capability overrides and practical workflow settings.

CREATE TABLE IF NOT EXISTS branch_role_capabilities (
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('branch_admin', 'accountant', 'cashier', 'salesperson', 'viewer')),
    permission TEXT NOT NULL,
    granted BOOLEAN NOT NULL,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, role, permission)
);

CREATE TABLE IF NOT EXISTS branch_workflow_settings (
    tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    require_journal_approval BOOLEAN NOT NULL DEFAULT TRUE,
    allow_branch_admin_self_approval BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE branch_role_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_workflow_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS branch_role_capabilities_tenant_isolation ON branch_role_capabilities;
CREATE POLICY branch_role_capabilities_tenant_isolation ON branch_role_capabilities
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS branch_workflow_settings_tenant_isolation ON branch_workflow_settings;
CREATE POLICY branch_workflow_settings_tenant_isolation ON branch_workflow_settings
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- +goose Down
DROP TABLE IF EXISTS branch_workflow_settings;
DROP TABLE IF EXISTS branch_role_capabilities;
