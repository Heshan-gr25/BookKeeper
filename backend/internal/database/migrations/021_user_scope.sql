-- +goose Up
ALTER POLICY users_tenant_isolation ON users USING (
    tenant_id::text = current_setting('app.tenant_id', true)
    OR (NULLIF(current_setting('app.tenant_id', true), '') IS NULL
        AND current_setting('app.identity_access', true) = 'on')
);
-- +goose Down
ALTER POLICY users_tenant_isolation ON users USING (
    NULLIF(current_setting('app.tenant_id', true), '') IS NULL
    OR tenant_id::text = current_setting('app.tenant_id', true)
);
