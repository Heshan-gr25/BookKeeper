-- +goose Up
-- Hardening:
-- 1. Enforce strict immutability on journal_line_items so new lines cannot be inserted
--    into (or moved into) an already-posted journal entry.
-- 2. Enable PostgreSQL Row-Level Security (RLS) on newer tenant-scoped tables.

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION prevent_posted_journal_line_mutation() RETURNS TRIGGER AS $$
DECLARE
    entry_state TEXT;
BEGIN
    SELECT state INTO entry_state
    FROM journal_entries
    WHERE id = NEW.journal_entry_id AND tenant_id = NEW.tenant_id;

    IF entry_state = 'posted' THEN
        RAISE EXCEPTION 'cannot insert or move line items into a posted journal entry'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

DROP TRIGGER IF EXISTS trg_prevent_posted_journal_line_insert ON journal_line_items;
CREATE TRIGGER trg_prevent_posted_journal_line_insert
    BEFORE INSERT OR UPDATE OF journal_entry_id ON journal_line_items
    FOR EACH ROW EXECUTE FUNCTION prevent_posted_journal_line_mutation();

-- +goose StatementBegin
DO $$
DECLARE
    tbl TEXT;
    pol_name TEXT;
    tables TEXT[] := ARRAY[
        'governance_policies',
        'policy_change_requests',
        'branch_workflow_settings',
        'branch_role_permissions',
        'daily_cash_closes',
        'notifications',
        'broadcast_announcements',
        'broadcast_recipients',
        'bank_statement_lines',
        'document_sequences'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'tenant_id'
        ) THEN
            EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
            pol_name := tbl || '_tenant_isolation';
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl AND policyname = pol_name
            ) THEN
                EXECUTE format(
                    'CREATE POLICY %I ON %I USING (
                        current_setting(''app.tenant_id'', true) IS NULL
                        OR current_setting(''app.tenant_id'', true) = ''''
                        OR tenant_id = current_setting(''app.tenant_id'', true)::uuid
                    ) WITH CHECK (
                        current_setting(''app.tenant_id'', true) IS NULL
                        OR current_setting(''app.tenant_id'', true) = ''''
                        OR tenant_id = current_setting(''app.tenant_id'', true)::uuid
                    )',
                    pol_name, tbl
                );
            END IF;
        END IF;
    END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER IF EXISTS trg_prevent_posted_journal_line_insert ON journal_line_items;
DROP FUNCTION IF EXISTS prevent_posted_journal_line_mutation();
