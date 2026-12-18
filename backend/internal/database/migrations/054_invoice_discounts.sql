-- +goose Up
ALTER TABLE invoices
    ADD COLUMN discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0
        CHECK (discount_percent >= 0 AND discount_percent <= 100),
    ADD COLUMN discount_amount NUMERIC(15,2) NOT NULL DEFAULT 0
        CHECK (discount_amount >= 0);

ALTER TABLE invoice_line_items
    ADD COLUMN discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0
        CHECK (discount_percent >= 0 AND discount_percent <= 100);

-- +goose Down
ALTER TABLE invoice_line_items DROP COLUMN discount_percent;
ALTER TABLE invoices DROP COLUMN discount_amount, DROP COLUMN discount_percent;
