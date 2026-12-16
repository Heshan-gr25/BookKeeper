# Account invitations and user isolation

Apply migrations 019 through 021 in order with the migration account. Run the API with AUTO_MIGRATE=false and a database role that does not own tables and has neither SUPERUSER nor BYPASSRLS. The account used by cmd/seed needs permission to run migrations.

## Invite a user

Create a user with a generated temporary password. In the admin user drawer or workspace Users panel, open that new account and choose Invite user. Only a manager with permission over the user and tenant can issue an invitation. The user must have no login history and still require an initial password change.

Issuing an invitation sets the account to pending. A replacement invalidates the previous link. The recipient opens the link and sets a password within 24 hours. A successful activation consumes the link and enables sign-in. Use the normal password reset process for returning users.

## Delivery

Set PUBLIC_WEB_URL to the HTTPS origin serving the frontend. Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM in the API environment. The sender uses implicit TLS on port 465. Keep credentials in the deployment secret store.

If email is unavailable, the API returns a single-use token to the authorized manager. The UI builds a private link using the current web origin. Share it only with the intended recipient. Avoid copying links into tickets or logs.

## Isolation checks

With a non-owner API account, an unscoped SELECT from users should return zero rows. Inside a tenant transaction, queries must return only that tenant's rows. Login, hierarchy checks and platform inspection use transaction-local identity access. Treat that setting as a trusted application control. It does not protect against someone with direct database credentials setting it deliberately.

Migration 021 covers users. Other tables have separate policies and need independent verification before production.
