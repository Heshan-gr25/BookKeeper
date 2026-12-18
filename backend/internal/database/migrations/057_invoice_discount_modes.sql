-- +goose Up
ALTER TABLE invoices
    ADD COLUMN discount_type TEXT NOT NULL DEFAULT 'percent'
        CHECK (discount_type IN ('percent', 'amount'));

ALTER TABLE invoice_line_items
    ADD COLUMN discount_type TEXT NOT NULL DEFAULT 'percent'
        CHECK (discount_type IN ('percent', 'amount'));

-- +goose Down
ALTER TABLE invoice_line_items DROP COLUMN discount_type;
ALTER TABLE invoices DROP COLUMN discount_type;
