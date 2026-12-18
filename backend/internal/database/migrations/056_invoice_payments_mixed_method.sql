-- +goose Up
-- Split-tender receipts post a parent payment_method of 'mixed'; when the
-- reserved receipt is applied it is copied into invoice_payments, so that
-- table must accept the same value.
-- +goose StatementBegin
DO $add_mixed_method$
DECLARE
    matching_names name[];
BEGIN
    SELECT array_agg(c.conname ORDER BY c.conname)
    INTO matching_names
    FROM pg_catalog.pg_constraint AS c
    WHERE c.conrelid = 'public.invoice_payments'::regclass
      AND c.contype = 'c'
      AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text)
           FROM pg_catalog.pg_attribute AS a
           WHERE a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)) = ARRAY['payment_method']::text[];
    IF cardinality(matching_names) <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one payment_method check, found %', COALESCE(cardinality(matching_names), 0);
    END IF;
    EXECUTE format('ALTER TABLE public.invoice_payments DROP CONSTRAINT %I', matching_names[1]);
END;
$add_mixed_method$;
-- +goose StatementEnd
ALTER TABLE invoice_payments ADD CONSTRAINT invoice_payments_payment_method_check
    CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other', 'mixed'));

-- +goose Down
-- +goose StatementBegin
DO $drop_mixed_method$
BEGIN
    ALTER TABLE invoice_payments DROP CONSTRAINT invoice_payments_payment_method_check;
    ALTER TABLE invoice_payments ADD CONSTRAINT invoice_payments_payment_method_check
        CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other'));
END;
$drop_mixed_method$;
-- +goose StatementEnd
