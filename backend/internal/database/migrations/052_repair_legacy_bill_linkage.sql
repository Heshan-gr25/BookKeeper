-- +goose Up
-- Some shared installations applied a different bank-provisioning migration 047.
-- Repair missing schema by presence; never rewrite goose history or infer financial links.
ALTER TABLE branch_workflow_settings
 ADD COLUMN IF NOT EXISTS keep_manual_journal_drafts boolean NOT NULL DEFAULT true,
 ADD COLUMN IF NOT EXISTS keep_transaction_drafts boolean NOT NULL DEFAULT false;
-- +goose StatementBegin
DO $repair$
BEGIN
IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='bills'::regclass AND conname='bills_tenant_id_unique') THEN
 ALTER TABLE bills ADD CONSTRAINT bills_tenant_id_unique UNIQUE(tenant_id,id);
 END IF;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS accrual_journal_entry_id uuid;
IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='bills'::regclass AND conname='bills_accrual_tenant_fk') THEN
 ALTER TABLE bills ADD CONSTRAINT bills_accrual_tenant_fk FOREIGN KEY(tenant_id,accrual_journal_entry_id) REFERENCES journal_entries(tenant_id,id);
 END IF;
IF to_regclass('public.bill_payment_requests') IS NULL THEN
CREATE TABLE bill_payment_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES tenants(id),bill_id uuid NOT NULL REFERENCES bills(id),journal_entry_id uuid NOT NULL UNIQUE REFERENCES journal_entries(id),amount numeric(15,2) NOT NULL CHECK(amount>0),status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','applied','cancelled','reversed')),reversal_journal_entry_id uuid UNIQUE REFERENCES journal_entries(id),created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE bill_payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_payment_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bill_payment_requests USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
ALTER TABLE bill_payment_requests ADD CONSTRAINT bill_request_bill_tenant_fk FOREIGN KEY(tenant_id,bill_id) REFERENCES bills(tenant_id,id);
ALTER TABLE bill_payment_requests ADD CONSTRAINT bill_request_journal_tenant_fk FOREIGN KEY(tenant_id,journal_entry_id) REFERENCES journal_entries(tenant_id,id);
ALTER TABLE bill_payment_requests ADD CONSTRAINT bill_request_reversal_tenant_fk FOREIGN KEY(tenant_id,reversal_journal_entry_id) REFERENCES journal_entries(tenant_id,id);
CREATE INDEX bill_payment_requests_bill_idx ON bill_payment_requests(tenant_id,bill_id,status);
END IF;
END $repair$;
-- +goose StatementEnd
-- +goose Down
-- Forward repair: retain linkage and constraints used by posted records.
SELECT 1;
