-- +goose Up
ALTER TABLE invoices
    ADD COLUMN invoice_type TEXT NOT NULL DEFAULT 'credit'
    CHECK (invoice_type IN ('credit', 'cash'));

ALTER TABLE invoice_line_items
    ADD COLUMN tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE;

-- Tax-inclusive prices include the tax in the gross amount. Keep the existing
-- exclusive-tax invariant while supporting the service's inclusive calculation.
ALTER TABLE invoice_line_items DROP CONSTRAINT invoice_line_items_line_total_check;
ALTER TABLE invoice_line_items ADD CONSTRAINT invoice_line_items_line_total_check
    CHECK (line_total >= 0 AND line_total =
        round(quantity * unit_price, 2) - discount_amount
        - CASE WHEN tax_inclusive THEN tax_amount ELSE 0 END);

-- +goose Down
ALTER TABLE invoices DROP COLUMN invoice_type;
-- Restoring the original check intentionally fails if inclusive-tax rows exist.
-- Do not rewrite historical invoice values during a rollback.
ALTER TABLE invoice_line_items DROP CONSTRAINT invoice_line_items_line_total_check;
ALTER TABLE invoice_line_items ADD CONSTRAINT invoice_line_items_line_total_check
    CHECK (line_total = round(quantity * unit_price, 2) - discount_amount);
ALTER TABLE invoice_line_items DROP COLUMN tax_inclusive;
