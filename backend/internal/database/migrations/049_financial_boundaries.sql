-- +goose Up
ALTER TABLE accounts ADD COLUMN book_purpose text NOT NULL DEFAULT '' CHECK(book_purpose IN ('','cash','petty_cash','bank'));
UPDATE accounts a SET book_purpose=CASE WHEN lower(a.name) LIKE '%petty%' THEN 'petty_cash' WHEN lower(a.name) LIKE '%bank%' THEN 'bank' WHEN lower(a.name) LIKE '%cash%' THEN 'cash' ELSE '' END FROM chart_of_accounts c WHERE c.id=a.chart_account_id AND c.tenant_id=a.tenant_id AND c.type='asset';
-- Infer only on creation. Display-name changes must never reclassify posted history.
-- +goose StatementBegin
CREATE FUNCTION assign_monetary_account_purpose() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.book_purpose='' AND (TG_OP='INSERT' OR NOT EXISTS(SELECT 1 FROM journal_line_items l JOIN journal_entries j ON j.id=l.journal_entry_id WHERE l.account_id=NEW.id AND j.state='posted')) AND EXISTS(SELECT 1 FROM chart_of_accounts c WHERE c.id=NEW.chart_account_id AND c.tenant_id=NEW.tenant_id AND c.type='asset') THEN
 NEW.book_purpose:=CASE WHEN lower(NEW.name) LIKE '%petty%' THEN 'petty_cash' WHEN lower(NEW.name) LIKE '%bank%' THEN 'bank' WHEN lower(NEW.name) LIKE '%cash%' THEN 'cash' ELSE '' END;
 END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER assign_account_purpose BEFORE INSERT OR UPDATE OF name ON accounts FOR EACH ROW EXECUTE FUNCTION assign_monetary_account_purpose();
-- Strict boundaries: system workers use an explicit authorized identity transaction.
-- +goose StatementBegin
DO $$ DECLARE t text; p record; BEGIN
 FOREACH t IN ARRAY ARRAY['governance_policies','daily_cash_closes'] LOOP
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t LOOP
   EXECUTE format('DROP POLICY %I ON %I',p.policyname,t);
  END LOOP;
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY financial_tenant_boundary ON %I USING (tenant_id::text=NULLIF(current_setting(''app.tenant_id'',true),'''') OR current_setting(''app.identity_access'',true)=''on'') WITH CHECK (tenant_id::text=NULLIF(current_setting(''app.tenant_id'',true),'''') OR current_setting(''app.identity_access'',true)=''on'')',t);
 END LOOP;
END $$;
-- +goose StatementEnd
-- +goose Down
DROP TRIGGER assign_account_purpose ON accounts;
DROP FUNCTION assign_monetary_account_purpose();
ALTER TABLE accounts DROP COLUMN book_purpose;
-- Keep strengthened tenant boundaries on rollback.
