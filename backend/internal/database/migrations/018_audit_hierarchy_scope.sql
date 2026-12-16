-- +goose Up
-- Allow audit queries to include only tenant IDs resolved from the authenticated tenant hierarchy.
DROP POLICY IF EXISTS audit_logs_tenant_isolation ON audit_logs;
CREATE POLICY audit_logs_tenant_isolation ON audit_logs
    USING (
        current_setting('app.tenant_id', true) IS NULL
        OR current_setting('app.tenant_id', true) = ''
        OR tenant_id::text = current_setting('app.tenant_id', true)
        OR tenant_id = ANY(
            COALESCE(
                NULLIF(current_setting('app.audit_tenant_ids', true), '')::uuid[],
                ARRAY[]::uuid[]
            )
        )
    );

-- +goose Down
DROP POLICY IF EXISTS audit_logs_tenant_isolation ON audit_logs;
CREATE POLICY audit_logs_tenant_isolation ON audit_logs
    USING (
        current_setting('app.tenant_id', true) IS NULL
        OR current_setting('app.tenant_id', true) = ''
        OR tenant_id::text = current_setting('app.tenant_id', true)
    );
