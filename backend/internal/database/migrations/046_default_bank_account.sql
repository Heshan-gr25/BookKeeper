-- +goose Up
-- Every branch needs a bank posting account for Bank Book transactions.
-- Keep this idempotent for both newly-created and existing branches.
-- +goose StatementBegin
CREATE FUNCTION provision_default_bank_account(p_tenant_id UUID) RETURNS VOID AS $$
DECLARE
    candidate_code INTEGER;
    chart_id UUID;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM tenants t
        JOIN accounting_books b ON b.tenant_id = t.id AND b.book_type = 'bank' AND b.is_active
        WHERE t.id = p_tenant_id AND t.type = 'branch'
    ) THEN
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1 FROM accounts a
        JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
        WHERE a.tenant_id = p_tenant_id AND a.is_active AND c.type = 'asset'
          AND LOWER(a.name) LIKE '%bank%'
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
            VALUES (p_tenant_id, candidate_code::TEXT, 'Commercial Bank', 'asset', TRUE)
            RETURNING id INTO chart_id;

            INSERT INTO accounts (tenant_id, chart_account_id, account_code, name, opening_balance, is_active)
            VALUES (p_tenant_id, chart_id, candidate_code::TEXT, 'Commercial Bank', 0, TRUE);
            RETURN;
        END IF;
    END LOOP;

    RAISE EXCEPTION 'no available account code for a default bank account in tenant %', p_tenant_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION provision_default_bank_account(UUID) FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION tenants_provision_default_bank_account() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.type = 'branch' THEN
        PERFORM provision_default_bank_account(NEW.id);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
-- +goose StatementEnd

CREATE TRIGGER tenants_provision_bank_account
    AFTER INSERT ON tenants
    FOR EACH ROW EXECUTE FUNCTION tenants_provision_default_bank_account();

SELECT provision_default_bank_account(id) FROM tenants WHERE type = 'branch';

-- +goose Down
DROP TRIGGER IF EXISTS tenants_provision_bank_account ON tenants;
DROP FUNCTION IF EXISTS tenants_provision_default_bank_account();
DROP FUNCTION IF EXISTS provision_default_bank_account(UUID);
