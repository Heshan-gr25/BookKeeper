-- +goose Up
ALTER TABLE invoices
    ADD COLUMN invoice_type TEXT NOT NULL DEFAULT 'credit'
    CHECK (invoice_type IN ('credit', 'cash'));

ALTER TABLE invoice_line_items
    ADD COLUMN tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE;

-- Tax-inclusive prices include the tax in the gross amount. Keep the existing
-- exclusive-tax invariant while supporting the service's inclusive calculation.
-- Migration 008 declared this check inline, so PostgreSQL generated its name.
-- Locate precisely the known old formula; never guess a constraint name or drop
-- a different accounting guard. An unexpected pre-existing schema must fail.
-- +goose StatementBegin
DO $legacy_invoice_line_total$
DECLARE
    matching_names name[];
BEGIN
    SELECT array_agg(c.conname ORDER BY c.conname)
    INTO matching_names
    FROM pg_catalog.pg_constraint AS c
    WHERE c.conrelid = 'public.invoice_line_items'::regclass
      AND c.contype = 'c'
      AND (
          SELECT array_agg(a.attname::text ORDER BY a.attname::text)
          FROM pg_catalog.pg_attribute AS a
          WHERE a.attrelid = c.conrelid
            AND a.attnum = ANY(c.conkey)
      ) = ARRAY['discount_amount', 'line_total', 'quantity', 'unit_price']::text[]
      AND regexp_replace(pg_catalog.pg_get_expr(c.conbin, c.conrelid),
          '[[:space:]()]', '', 'g') =
          'line_total=roundquantity*unit_price,2-discount_amount';

    IF COALESCE(cardinality(matching_names), 0) <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one legacy invoice line-total check, found %',
            COALESCE(cardinality(matching_names), 0);
    END IF;

    EXECUTE format('ALTER TABLE public.invoice_line_items DROP CONSTRAINT %I',
        matching_names[1]);
END;
$legacy_invoice_line_total$;
-- +goose StatementEnd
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
