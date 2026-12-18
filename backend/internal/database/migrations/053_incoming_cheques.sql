-- +goose Up
CREATE TABLE cheques (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id),
 invoice_id uuid NOT NULL, customer_id uuid NOT NULL,
 cheque_number text NOT NULL, bank_name text NOT NULL, amount numeric(15,2) NOT NULL CHECK(amount>0),
 received_date date NOT NULL, cheque_date date NOT NULL, deposited_date date, cleared_date date,
 bank_account_id uuid, receivable_account_id uuid, payment_request_id uuid UNIQUE, reversal_journal_id uuid UNIQUE,
 status text NOT NULL DEFAULT 'received' CHECK(status IN ('received','deposited','clearing','cleared','reversal_pending','dishonoured','cancelled')),
 notes text NOT NULL DEFAULT '', receipt_payload jsonb NOT NULL, created_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,invoice_id) REFERENCES invoices(tenant_id,id),
 FOREIGN KEY(tenant_id,customer_id) REFERENCES customer_branches(tenant_id,customer_id),
 FOREIGN KEY(tenant_id,bank_account_id) REFERENCES accounts(tenant_id,id),
 FOREIGN KEY(tenant_id,receivable_account_id) REFERENCES accounts(tenant_id,id),
 FOREIGN KEY(tenant_id,reversal_journal_id) REFERENCES journal_entries(tenant_id,id),
 CHECK(deposited_date IS NULL OR deposited_date>=GREATEST(received_date,cheque_date)),
 CHECK(cleared_date IS NULL OR cleared_date>=deposited_date)
);
CREATE UNIQUE INDEX cheque_instrument_identity ON cheques(tenant_id,customer_id,lower(btrim(bank_name)),lower(btrim(cheque_number)));
CREATE INDEX cheques_invoice_status ON cheques(tenant_id,invoice_id,status);
ALTER TABLE invoice_payment_requests ADD CONSTRAINT payment_requests_tenant_id_unique UNIQUE(tenant_id,id);
ALTER TABLE cheques ADD CONSTRAINT cheque_payment_request_tenant_fk FOREIGN KEY(tenant_id,payment_request_id) REFERENCES invoice_payment_requests(tenant_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE cheque_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL,cheque_id uuid NOT NULL,
 request_id uuid,action text NOT NULL,event_date date NOT NULL,actor_id uuid NOT NULL REFERENCES users(id),
 payload jsonb NOT NULL DEFAULT '{}',journal_entry_id uuid,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,cheque_id) REFERENCES cheques(tenant_id,id),
 FOREIGN KEY(tenant_id,journal_entry_id) REFERENCES journal_entries(tenant_id,id), UNIQUE(tenant_id,request_id)
);
CREATE INDEX cheque_event_history ON cheque_events(tenant_id,cheque_id,created_at,id);
ALTER TABLE cheques ENABLE ROW LEVEL SECURITY;
ALTER TABLE cheques FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cheques USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
ALTER TABLE cheque_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cheque_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cheque_events USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
-- +goose StatementBegin
CREATE FUNCTION immutable_cheque_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'cheque events are immutable'; END $$;
-- +goose StatementEnd
CREATE TRIGGER cheque_events_immutable BEFORE UPDATE OR DELETE ON cheque_events FOR EACH ROW EXECUTE FUNCTION immutable_cheque_event();
-- +goose Down
DROP TABLE cheque_events;
DROP FUNCTION immutable_cheque_event();
DROP TABLE cheques;
ALTER TABLE invoice_payment_requests DROP CONSTRAINT payment_requests_tenant_id_unique;
