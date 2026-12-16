\set ON_ERROR_STOP on
\getenv runtime_role_password RUNTIME_DB_PASSWORD

\if :{?runtime_role_password}
\else
\echo 'RUNTIME_DB_PASSWORD must be set to a non-empty local development password.'
DO $missing_password$
BEGIN
    RAISE EXCEPTION 'RUNTIME_DB_PASSWORD must be set to a non-empty local development password';
END
$missing_password$;
\endif

SELECT length(:'runtime_role_password') > 0 AS runtime_role_password_is_set \gset
\if :runtime_role_password_is_set
\else
\echo 'RUNTIME_DB_PASSWORD must be set to a non-empty local development password.'
DO $empty_password$
BEGIN
    RAISE EXCEPTION 'RUNTIME_DB_PASSWORD must be set to a non-empty local development password';
END
$empty_password$;
\endif

-- This script is intended for psql and must run using the privileged local owner DSN.
DO $provision$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bookkeeper_app') THEN
        EXECUTE 'CREATE ROLE bookkeeper_app';
    END IF;
END
$provision$;

DO $ownership$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_class AS relation
        JOIN pg_namespace AS schema ON schema.oid = relation.relnamespace
        WHERE schema.nspname = 'public'
            AND relation.relkind IN ('r', 'p')
            AND relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = 'bookkeeper_app')
    ) OR EXISTS (
        SELECT 1
        FROM pg_namespace
        WHERE nspname = 'public'
            AND nspowner = (SELECT oid FROM pg_roles WHERE rolname = 'bookkeeper_app')
    ) OR EXISTS (
        SELECT 1
        FROM pg_database
        WHERE datname = current_database()
            AND datdba = (SELECT oid FROM pg_roles WHERE rolname = 'bookkeeper_app')
    ) THEN
        RAISE EXCEPTION 'bookkeeper_app owns application tables or schema; transfer ownership before provisioning';
    END IF;
END
$ownership$;

ALTER ROLE bookkeeper_app
    WITH LOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOINHERIT
    NOBYPASSRLS
    PASSWORD :'runtime_role_password';

DO $memberships$
DECLARE
    granted_role RECORD;
BEGIN
    FOR granted_role IN
        SELECT granted.rolname
        FROM pg_auth_members AS membership
        JOIN pg_roles AS granted ON granted.oid = membership.roleid
        JOIN pg_roles AS member ON member.oid = membership.member
        WHERE member.rolname = 'bookkeeper_app'
    LOOP
        EXECUTE format('REVOKE %I FROM bookkeeper_app', granted_role.rolname);
    END LOOP;

    EXECUTE format('REVOKE CREATE ON DATABASE %I FROM bookkeeper_app', current_database());
END
$memberships$;

REVOKE CREATE ON SCHEMA public FROM bookkeeper_app;
