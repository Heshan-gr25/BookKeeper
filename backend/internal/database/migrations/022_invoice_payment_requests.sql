-- +goose Up
CREATE TABLE invoice_payment_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    invoice_id UUID NOT NULL,
    journal_entry_id UUID NOT NULL,
    payment_date DATE NOT NULL,
    amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'cheque', 'other')),
    reference TEXT NOT NULL DEFAULT '' CHECK (char_length(reference) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
    created_by UUID NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices(tenant_id, id),
    FOREIGN KEY (tenant_id, journal_entry_id) REFERENCES journal_entries(tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, journal_entry_id)
);
CREATE INDEX idx_invoice_payment_requests_pending ON invoice_payment_requests(tenant_id, invoice_id) WHERE status = 'pending';
ALTER TABLE invoice_payment_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY invoice_payment_requests_tenant ON invoice_payment_requests
    USING (tenant_id::text = current_setting('app.tenant_id', true))
    WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

-- +goose Down
DROP TABLE IF EXISTS invoice_payment_requests;
