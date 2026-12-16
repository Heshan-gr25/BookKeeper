-- +goose Up
-- +goose StatementBegin
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS max_businesses INT,
    ADD COLUMN IF NOT EXISTS max_branches INT,
    ADD COLUMN IF NOT EXISTS max_users INT;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE tenants
    DROP COLUMN IF EXISTS max_businesses,
    DROP COLUMN IF EXISTS max_branches,
    DROP COLUMN IF EXISTS max_users;
-- +goose StatementEnd
