-- +goose Up
ALTER TABLE users ADD COLUMN invitation_hash text UNIQUE, ADD COLUMN invitation_expires_at timestamptz;
-- +goose StatementBegin
CREATE FUNCTION invalidate_user_invitation() RETURNS trigger AS $$
BEGIN
    IF NEW.status <> 'pending' OR OLD.email <> NEW.email OR OLD.role <> NEW.role
       OR OLD.tenant_id <> NEW.tenant_id OR OLD.password_hash <> NEW.password_hash THEN
        NEW.invitation_hash := NULL;
        NEW.invitation_expires_at := NULL;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE TRIGGER invalidate_user_invitation BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION invalidate_user_invitation();
-- +goose Down
DROP TRIGGER invalidate_user_invitation ON users;
DROP FUNCTION invalidate_user_invitation();
ALTER TABLE users DROP COLUMN invitation_hash, DROP COLUMN invitation_expires_at;
