-- +goose Up
-- The starting drawer float is existing business cash, independent of ledger comparison.
-- Remove only the legacy requirement for variance explanations, preserving history.
-- +goose StatementBegin
DO $$
DECLARE constraint_row RECORD;
BEGIN
 FOR constraint_row IN
  SELECT conname FROM pg_constraint
  WHERE conrelid = 'daily_cash_openings'::regclass AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%variance%'
    AND pg_get_constraintdef(oid) LIKE '%notes%'
 LOOP
  EXECUTE format('ALTER TABLE daily_cash_openings DROP CONSTRAINT %I', constraint_row.conname);
 END LOOP;
END;
$$;
-- +goose StatementEnd

-- +goose Down
-- Existing optional-note openings remain valid on rollback; enforce for new writes only.
ALTER TABLE daily_cash_openings ADD CONSTRAINT daily_cash_openings_variance_note
 CHECK (variance = 0 OR length(trim(notes)) > 0) NOT VALID;
