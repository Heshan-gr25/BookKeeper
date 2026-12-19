-- +goose Up
-- 012_business_owner_role.sql
-- Adds the 'business_owner' role to complete the 4-tier management hierarchy:
-- Product Owner -> Firm Admin -> Business Owner -> Branch Admin / Staff.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (
    role IN (
        'product_owner',
        'firm_admin',
        'business_owner',
        'branch_admin',
        'accountant',
        'cashier',
        'salesperson',
        'viewer'
    )
);

-- +goose Down
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (
    role IN (
        'product_owner',
        'firm_admin',
        'branch_admin',
        'accountant',
        'cashier',
        'salesperson',
        'viewer'
    )
);
