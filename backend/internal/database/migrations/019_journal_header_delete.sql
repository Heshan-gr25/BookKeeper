-- +goose Up
-- The shared trigger returns NEW for journal headers. On DELETE this is NULL
-- and silently skips deletion, so only invoke it for protected headers.
DROP TRIGGER journal_entries_immutable ON journal_entries;
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
    FOR EACH ROW WHEN (OLD.state = 'posted')
    EXECUTE FUNCTION prevent_posted_journal_mutation();

-- +goose Down
DROP TRIGGER journal_entries_immutable ON journal_entries;
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION prevent_posted_journal_mutation();
