-- +goose Up
ALTER TABLE invoices
    ADD COLUMN invoice_type TEXT NOT NULL DEFAULT 'credit'
    CHECK (invoice_type IN ('credit', 'cash'));

ALTER TABLE invoice_line_items
    ADD COLUMN tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE;

-- +goose Down
ALTER TABLE invoices DROP COLUMN invoice_type;
ALTER TABLE invoice_line_items DROP COLUMN tax_inclusive;
