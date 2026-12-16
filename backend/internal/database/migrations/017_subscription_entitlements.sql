-- +goose Up
ALTER TABLE subscription_plans
    ADD COLUMN IF NOT EXISTS features JSONB NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO subscription_plans (id, label, price_lkr, billing_model, summary, is_active, sort_order, features)
VALUES
    ('standard', 'Standard (Per Branch)', 3000.00, 'per_branch', 'LKR 3,000 / branch / mo', TRUE, 1, '{"approval_workflow": false}'::jsonb),
    ('starter', 'Starter (1 Branch)', 3000.00, 'flat', 'LKR 3,000 / mo · 1 branch', TRUE, 2, '{"approval_workflow": false}'::jsonb),
    ('professional', 'Professional', 15000.00, 'per_branch', '', TRUE, 3, '{"approval_workflow": true}'::jsonb),
    ('business', 'Business (5 Branches)', 15000.00, 'flat', 'LKR 15,000 / mo · Up to 5 branches', TRUE, 4, '{"approval_workflow": true}'::jsonb),
    ('enterprise', 'Enterprise', 0.00, 'custom', 'Custom LKR · Unlimited branches', TRUE, 5, '{"approval_workflow": true}'::jsonb)
ON CONFLICT (id) DO UPDATE
SET features = subscription_plans.features || EXCLUDED.features,
    sort_order = EXCLUDED.sort_order;

-- +goose Down
ALTER TABLE subscription_plans
    DROP COLUMN IF EXISTS features;
