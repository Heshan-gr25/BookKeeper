-- +goose Up
ALTER TABLE cheques
    ADD COLUMN bank_code text NOT NULL DEFAULT '' CHECK (bank_code = '' OR bank_code ~ '^[0-9]{4}$'),
    ADD COLUMN branch_code text NOT NULL DEFAULT '' CHECK (branch_code = '' OR branch_code ~ '^[0-9]{3}$');

-- +goose Down
ALTER TABLE cheques DROP COLUMN branch_code, DROP COLUMN bank_code;
