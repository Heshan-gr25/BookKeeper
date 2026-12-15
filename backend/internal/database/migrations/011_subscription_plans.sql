-- +goose Up
-- 011_subscription_plans.sql
-- Dynamic subscription plans catalog anchored at LKR 3,000 per branch / month.

CREATE TABLE IF NOT EXISTS subscription_plans (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    price_lkr DECIMAL(15,2) NOT NULL DEFAULT 3000.00 CHECK (price_lkr >= 0),
    billing_model TEXT NOT NULL DEFAULT 'per_branch' CHECK (billing_model IN ('per_branch', 'flat', 'custom')),
    summary TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO subscription_plans (id, label, price_lkr, billing_model, summary, is_active, sort_order)
VALUES
    ('standard',   'Standard (Per Branch)', 3000.00,  'per_branch', 'LKR 3,000 / branch / mo',            TRUE, 1),
    ('starter',    'Starter (1 Branch)',    3000.00,  'flat',       'LKR 3,000 / mo · 1 branch',          TRUE, 2),
    ('business',   'Business (5 Branches)', 15000.00, 'flat',       'LKR 15,000 / mo · Up to 5 branches', TRUE, 3),
    ('enterprise', 'Enterprise',            0.00,     'custom',     'Custom LKR · Unlimited branches',    TRUE, 4)
ON CONFLICT (id) DO NOTHING;

-- Allow dynamic plan IDs on subscriptions and align default price to LKR 3,000/branch.
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_plan_check;
ALTER TABLE subscriptions ALTER COLUMN plan SET DEFAULT 'standard';
ALTER TABLE subscriptions ALTER COLUMN monthly_price_lkr SET DEFAULT 3000.00;

-- +goose Down
ALTER TABLE subscriptions ALTER COLUMN monthly_price_lkr SET DEFAULT 5000.00;
ALTER TABLE subscriptions ALTER COLUMN plan SET DEFAULT 'starter';
DROP TABLE IF EXISTS subscription_plans;
