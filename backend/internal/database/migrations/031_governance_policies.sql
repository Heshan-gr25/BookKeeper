-- +goose Up
-- Hierarchical Financial Governance Policies (Firm -> Business -> Branch)
-- and Escalated Policy Change Requests (Branch -> Business -> Firm).

CREATE TABLE IF NOT EXISTS governance_policies (
    tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    approval_threshold_lkr NUMERIC(15,2) NOT NULL DEFAULT 1000000.00 CHECK (approval_threshold_lkr >= 0),
    require_cheque_approval BOOLEAN NOT NULL DEFAULT TRUE,
    require_outgoing_approval BOOLEAN NOT NULL DEFAULT TRUE,
    outgoing_threshold_lkr NUMERIC(15,2) NOT NULL DEFAULT 100000.00 CHECK (outgoing_threshold_lkr >= 0),
    business_can_approve_limit_changes BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS policy_change_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    requested_by UUID NOT NULL REFERENCES users(id),
    state TEXT NOT NULL DEFAULT 'pending_business' CHECK (state IN ('pending_business', 'escalated_to_firm', 'approved', 'rejected')),
    proposed_threshold_lkr NUMERIC(15,2) NOT NULL CHECK (proposed_threshold_lkr >= 0),
    proposed_outgoing_threshold_lkr NUMERIC(15,2) NOT NULL CHECK (proposed_outgoing_threshold_lkr >= 0),
    proposed_require_cheque_approval BOOLEAN NOT NULL DEFAULT TRUE,
    proposed_require_outgoing_approval BOOLEAN NOT NULL DEFAULT TRUE,
    reason TEXT NOT NULL CHECK (char_length(reason) >= 3),
    reviewed_by UUID REFERENCES users(id),
    review_note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_policy_change_requests_branch ON policy_change_requests(branch_tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_policy_change_requests_state ON policy_change_requests(state, created_at DESC);

-- +goose Down
DROP TABLE IF EXISTS policy_change_requests;
DROP TABLE IF EXISTS governance_policies;
