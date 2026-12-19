-- +goose Up
-- Repair existing book tenants and provision bank assets even when legacy
-- tenant rows are not typed as branches. The active Bank Book is the source
-- of truth for whether this tenant needs a posting bank account.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION provision_default_bank_account(p_tenant_id UUID) RETURNS VOID AS $$
DECLARE
    candidate_code INTEGER;
    chart_id UUID;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text, 501));
    IF NOT EXISTS (
        SELECT 1 FROM accounting_books b
        WHERE b.tenant_id = p_tenant_id AND b.book_type = 'bank' AND b.is_active
    ) THEN
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM accounts a
        JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
        WHERE a.tenant_id = p_tenant_id AND a.is_active AND c.is_active
          AND c.type = 'asset' AND a.book_purpose = 'bank'
    ) THEN
        RETURN;
    END IF;

    FOR candidate_code IN 1010..1099 LOOP
        IF NOT EXISTS (
            SELECT 1 FROM chart_of_accounts c
            WHERE c.tenant_id = p_tenant_id AND c.code = candidate_code::TEXT
        ) AND NOT EXISTS (
            SELECT 1 FROM accounts a
            WHERE a.tenant_id = p_tenant_id AND a.account_code = candidate_code::TEXT
        ) THEN
            INSERT INTO chart_of_accounts (tenant_id, code, name, type, is_active)
            VALUES (p_tenant_id, candidate_code::TEXT, 'Bank account', 'asset', TRUE)
            RETURNING id INTO chart_id;

            INSERT INTO accounts (tenant_id, chart_account_id, account_code, name, opening_balance, is_active, book_purpose)
            VALUES (p_tenant_id, chart_id, candidate_code::TEXT, 'Bank account', 0, TRUE, 'bank');
            RETURN;
        END IF;
    END LOOP;

    RAISE EXCEPTION 'no available account code for a default bank account in tenant %', p_tenant_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION provision_default_bank_account(UUID) FROM PUBLIC;

-- New branch tenants receive their books from the original accounting book
-- trigger. Provisioning runs after that trigger and is safe for non-branch
-- tenant types that also own an active Bank Book.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION tenants_provision_default_bank_account() RETURNS TRIGGER AS $$
BEGIN
    PERFORM provision_default_bank_account(NEW.id);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
-- +goose StatementEnd

DROP TRIGGER IF EXISTS tenants_provision_bank_account ON tenants;
CREATE TRIGGER tenants_provision_bank_account
    AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION tenants_provision_default_bank_account();

-- Also provision when a Bank Book is added after the tenant itself exists.
-- This covers legacy/business-scoped tenants and newly activated Bank Books.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION accounting_books_provision_bank_account() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.book_type = 'bank' AND NEW.is_active THEN
        PERFORM provision_default_bank_account(NEW.tenant_id);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION accounting_books_provision_bank_account() FROM PUBLIC;
DROP TRIGGER IF EXISTS accounting_books_provision_bank_asset ON accounting_books;
CREATE TRIGGER accounting_books_provision_bank_asset
    AFTER INSERT OR UPDATE OF book_type, is_active ON accounting_books
    FOR EACH ROW EXECUTE FUNCTION accounting_books_provision_bank_account();

-- Backfill every existing tenant with an active Bank Book, not only rows whose
-- historical tenant type is exactly 'branch'.
SELECT provision_default_bank_account(b.tenant_id)
FROM accounting_books b
WHERE b.book_type = 'bank' AND b.is_active;

-- +goose Down
DROP TRIGGER IF EXISTS accounting_books_provision_bank_asset ON accounting_books;
DROP TRIGGER IF EXISTS tenants_provision_bank_account ON tenants;
DROP FUNCTION IF EXISTS accounting_books_provision_bank_account();
DROP FUNCTION IF EXISTS tenants_provision_default_bank_account();
DROP FUNCTION IF EXISTS provision_default_bank_account(UUID);
-- Retain accounts because posted history may reference them.
