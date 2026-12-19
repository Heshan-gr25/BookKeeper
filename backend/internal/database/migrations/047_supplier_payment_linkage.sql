-- +goose Up
ALTER TABLE bills ADD CONSTRAINT bills_tenant_id_unique UNIQUE(tenant_id,id);
ALTER TABLE bills ADD COLUMN accrual_journal_entry_id uuid;
ALTER TABLE bills ADD CONSTRAINT bills_accrual_tenant_fk FOREIGN KEY(tenant_id,accrual_journal_entry_id) REFERENCES journal_entries(tenant_id,id);
CREATE TABLE bill_payment_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES tenants(id),bill_id uuid NOT NULL REFERENCES bills(id),journal_entry_id uuid NOT NULL UNIQUE REFERENCES journal_entries(id),amount numeric(15,2) NOT NULL CHECK(amount>0),status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','applied','cancelled','reversed')),reversal_journal_entry_id uuid UNIQUE REFERENCES journal_entries(id),created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE bill_payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_payment_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bill_payment_requests USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
ALTER TABLE bill_payment_requests ADD CONSTRAINT bill_request_bill_tenant_fk FOREIGN KEY(tenant_id,bill_id) REFERENCES bills(tenant_id,id);
ALTER TABLE bill_payment_requests ADD CONSTRAINT bill_request_journal_tenant_fk FOREIGN KEY(tenant_id,journal_entry_id) REFERENCES journal_entries(tenant_id,id);
ALTER TABLE bill_payment_requests ADD CONSTRAINT bill_request_reversal_tenant_fk FOREIGN KEY(tenant_id,reversal_journal_entry_id) REFERENCES journal_entries(tenant_id,id);
CREATE INDEX bill_payment_requests_bill_idx ON bill_payment_requests(tenant_id,bill_id,status);
-- +goose Down
DROP TABLE bill_payment_requests;
ALTER TABLE bills DROP COLUMN accrual_journal_entry_id;
ALTER TABLE bills DROP CONSTRAINT bills_tenant_id_unique;
