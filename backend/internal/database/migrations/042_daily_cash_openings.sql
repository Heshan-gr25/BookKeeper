-- +goose Up
CREATE TABLE daily_cash_openings (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id UUID NOT NULL REFERENCES tenants(id),
 open_date DATE NOT NULL,
 expected_cash NUMERIC(15,2) NOT NULL,
 counted_cash NUMERIC(15,2) NOT NULL CHECK (counted_cash >= 0),
 variance NUMERIC(15,2) NOT NULL,
 status TEXT NOT NULL CHECK (status IN ('confirmed','pending_approval','rejected')),
 notes TEXT NOT NULL DEFAULT '' CHECK (octet_length(notes) <= 1000),
 opened_by UUID NOT NULL REFERENCES users(id),
 reviewed_by UUID REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 reviewed_at TIMESTAMPTZ,
 UNIQUE (tenant_id, open_date),
 CHECK (variance = counted_cash - expected_cash),
 CHECK (variance = 0 OR length(trim(notes)) > 0),
 CHECK (reviewed_by IS NULL OR reviewed_by <> opened_by)
);
ALTER TABLE daily_cash_openings ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_cash_openings FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_cash_openings_tenant ON daily_cash_openings
 USING (tenant_id::text = NULLIF(current_setting('app.tenant_id', true), ''))
 WITH CHECK (tenant_id::text = NULLIF(current_setting('app.tenant_id', true), ''));
-- Existing development databases may predate the dedicated runtime role.
-- The migration owner retains access; grant the restricted runtime role when provisioned.
-- +goose StatementBegin
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bookkeeper_app') THEN
  GRANT SELECT, INSERT, UPDATE ON daily_cash_openings TO bookkeeper_app;
  REVOKE DELETE ON daily_cash_openings FROM bookkeeper_app;
 END IF;
END;
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION protect_confirmed_cash_opening() RETURNS TRIGGER AS $$
BEGIN
 IF OLD.status = 'confirmed' THEN
  RAISE EXCEPTION 'confirmed cash opening is immutable' USING ERRCODE = 'check_violation';
 END IF;
 RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE TRIGGER daily_cash_opening_immutable BEFORE UPDATE OR DELETE ON daily_cash_openings
 FOR EACH ROW EXECUTE FUNCTION protect_confirmed_cash_opening();

-- +goose Down
DROP TABLE daily_cash_openings;
DROP FUNCTION protect_confirmed_cash_opening();
