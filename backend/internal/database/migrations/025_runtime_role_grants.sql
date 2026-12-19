-- +goose Up
-- +goose StatementBegin
DO $runtime_role$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bookkeeper_app') THEN
        RAISE EXCEPTION 'runtime role "bookkeeper_app" is missing; provision it before applying this migration';
    END IF;
END
$runtime_role$;
-- +goose StatementEnd

GRANT USAGE ON SCHEMA public TO bookkeeper_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bookkeeper_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO bookkeeper_app;
REVOKE ALL PRIVILEGES ON TABLE public.goose_db_version FROM bookkeeper_app;
GRANT SELECT ON TABLE public.goose_db_version TO bookkeeper_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bookkeeper_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO bookkeeper_app;

-- +goose Down
REVOKE SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM bookkeeper_app;
REVOKE USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public FROM bookkeeper_app;
REVOKE USAGE ON SCHEMA public FROM bookkeeper_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM bookkeeper_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    REVOKE USAGE, SELECT, UPDATE ON SEQUENCES FROM bookkeeper_app;
