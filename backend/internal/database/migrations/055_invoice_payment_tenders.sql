-- +goose Up
CREATE TABLE invoice_payment_tenders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    payment_request_id UUID NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other')),
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    reference TEXT NOT NULL DEFAULT '' CHECK (char_length(reference) <= 100),
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, payment_request_id) REFERENCES invoice_payment_requests(tenant_id, id) ON DELETE CASCADE,
    UNIQUE (tenant_id, id)
);
CREATE INDEX idx_invoice_payment_tenders_request ON invoice_payment_tenders(tenant_id, payment_request_id, sort_order);
ALTER TABLE invoice_payment_tenders ENABLE ROW LEVEL SECURITY;
CREATE POLICY invoice_payment_tenders_tenant ON invoice_payment_tenders
    USING (tenant_id::text = current_setting('app.tenant_id', true))
    WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

-- +goose StatementBegin
DO $add_mixed_method$
DECLARE
    matching_names name[];
BEGIN
    SELECT array_agg(c.conname ORDER BY c.conname)
    INTO matching_names
    FROM pg_catalog.pg_constraint AS c
    WHERE c.conrelid = 'public.invoice_payment_requests'::regclass
      AND c.contype = 'c'
      AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text)
           FROM pg_catalog.pg_attribute AS a
           WHERE a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)) = ARRAY['payment_method']::text[];
    IF cardinality(matching_names) <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one payment_method check, found %', COALESCE(cardinality(matching_names), 0);
    END IF;
    EXECUTE format('ALTER TABLE public.invoice_payment_requests DROP CONSTRAINT %I', matching_names[1]);
END;
$add_mixed_method$;
-- +goose StatementEnd
ALTER TABLE invoice_payment_requests ADD CONSTRAINT invoice_payment_requests_payment_method_check
    CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other', 'mixed'));

INSERT INTO invoice_payment_tenders (tenant_id, payment_request_id, method, amount, reference, sort_order)
SELECT tenant_id, id, payment_method, amount, reference, 0 FROM invoice_payment_requests
ON CONFLICT DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS invoice_payment_tenders;
-- +goose StatementBegin
DO $drop_mixed_method$
BEGIN
    ALTER TABLE invoice_payment_requests DROP CONSTRAINT invoice_payment_requests_payment_method_check;
    ALTER TABLE invoice_payment_requests ADD CONSTRAINT invoice_payment_requests_payment_method_check
        CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other'));
END;
$drop_mixed_method$;
-- +goose StatementEnd
