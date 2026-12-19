-- +goose Up
CREATE TABLE cheque_evidence (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), cheque_id uuid NOT NULL,
 storage_key text NOT NULL UNIQUE, original_name text NOT NULL, media_type text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('cheque','deposit','return','other')),
 size_bytes integer NOT NULL CHECK(size_bytes>0 AND size_bytes<=5242880),
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,cheque_id) REFERENCES cheques(tenant_id,id)
);
CREATE INDEX cheque_evidence_lookup ON cheque_evidence(tenant_id,cheque_id,created_at);
ALTER TABLE cheque_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE cheque_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cheque_evidence USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER cheque_evidence_immutable BEFORE UPDATE OR DELETE ON cheque_evidence FOR EACH ROW EXECUTE FUNCTION immutable_cheque_event();
CREATE INDEX approval_requests_cheque_latest ON approval_requests(tenant_id,entity_id,created_at DESC,id DESC) WHERE entity_type='journal_entry';
-- +goose Down
DROP INDEX approval_requests_cheque_latest;
DROP TABLE cheque_evidence;
