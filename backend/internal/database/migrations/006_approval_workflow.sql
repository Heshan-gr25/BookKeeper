-- +goose Up
-- 006_approval_workflow.sql
-- Approval queue and state machine (Draft -> Pending Approval -> Approved -> Posted / Rejected / Cancelled) with RLS.

CREATE TABLE IF NOT EXISTS approval_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('journal_entry', 'invoice', 'petty_cash', 'adjustment')),
    entity_id UUID NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending_approval' CHECK (state IN ('draft', 'pending_approval', 'approved', 'posted', 'rejected', 'cancelled')),
    summary TEXT NOT NULL DEFAULT '',
    amount_lkr DECIMAL(15,2) NOT NULL DEFAULT 0 CHECK (amount_lkr >= 0),
    submitted_by UUID NOT NULL REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    posted_by UUID REFERENCES users(id),
    rejection_reason TEXT NOT NULL DEFAULT '',
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_at TIMESTAMPTZ,
    posted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_tenant_state ON approval_requests(tenant_id, state, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approval_requests_entity ON approval_requests(entity_type, entity_id);

ALTER TABLE approval_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS approval_requests_tenant_isolation ON approval_requests;
CREATE POLICY approval_requests_tenant_isolation ON approval_requests
    USING (
        current_setting('app.tenant_id', true) IS NULL
        OR current_setting('app.tenant_id', true) = ''
        OR tenant_id::text = current_setting('app.tenant_id', true)
    );

-- +goose Down
DROP POLICY IF EXISTS approval_requests_tenant_isolation ON approval_requests;
DROP TABLE IF EXISTS approval_requests;
