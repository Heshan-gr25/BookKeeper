# Authentication and Tenant Isolation Implementation Plan

> Integration review: the migration numbers in this historical plan are provisional. The current runtime-role grant file collides with an existing 017 migration; agree on the applied history and final numbering before running Goose. Do not use this plan to change a shared database.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce the documented RBAC and tenant boundaries with a non-superuser runtime database role while preserving login, refresh, reset, and Product Owner workflows.

**Architecture:** Keep `DATABASE_URL` for the non-superuser API runtime and use a separate privileged `MIGRATION_DATABASE_URL` for Goose and local seeding. Tenant, hierarchy, platform, and credential lookups must use explicit transaction scopes; never rely on absent tenant context for access.

**Tech Stack:** Go 1.22+, Chi, PostgreSQL 15+, pgx, Goose, Next.js 16.5.1, Vitest.

**Spec:** [Authentication and Admin MVP Completion Design](./2026-12-15-auth-admin-mvp-design.md)

## Global Constraints

- Derive tenant identity from authenticated context; never trust a client-provided `tenant_id` as authorization.
- Product Owner platform access stays behind explicitly Product Owner-authorized admin operations and a platform-scoped data-access path.
- Missing `app.tenant_id` must never grant cross-tenant access.
- Use a privileged migration connection for Goose and a non-superuser, non-owner connection for API runtime queries.
- Production credentials remain external secrets; local defaults are development-only.
- Keep backend tests in `backend/tests/`.
- Preserve `AUTO_MIGRATE=false` and the separate `go run ./cmd/migrate` deployment workflow.

## Review Focus

1. A production `DATABASE_URL` accidentally points to a superuser or table owner; config and runtime-role tests must reject this setup.
2. A request or pool query without tenant scope reads or changes another tenant's users, tokens, approvals, audit logs, or subscriptions; test with the runtime DB role.
3. Login, refresh, password reset, and MFA lookups fail after RLS is made strict; exercise each flow through the runtime role.
4. Product Owner global reads become available to ordinary tenant roles; test explicit admin permission and denied roles.
5. Tenant hierarchy reads stop working for authorized descendant management; test Firm → Business → Branch scopes.

---

### Task 1: Separating runtime and migration database connections

**Files:**
- Modify: `backend/internal/config/config.go`
- Modify: `backend/cmd/server/main.go`
- Modify: `backend/cmd/migrate/main.go`
- Modify: `backend/cmd/seed/main.go`
- Test: `backend/tests/config/config_test.go`
- Modify: `docker-compose.yml`
- Modify: `docs/dev-docs/local-testing-runbook.md`

**Interfaces:**
- Consumes: current `Config.DatabaseURL`, `Config.AutoMigrate`, `database.Connect`, and `database.RunMigrations`.
- Produces: `Config.DatabaseURL` for the API runtime and `Config.MigrationDatabaseURL` from `MIGRATION_DATABASE_URL` for Goose and local seed operations.

- [ ] **Step 1: Write config tests** for `MIGRATION_DATABASE_URL` selection and the development-only fallback.
- [ ] **Step 2: Run the focused config tests** with `go test ./tests/config -run TestMigrationDatabaseURL -count=1`.
- [ ] **Step 3: Add `MigrationDatabaseURL` and update server/CLI connection setup.** With `AUTO_MIGRATE=true`, run migrations using the migration URL before connecting the serving pool with `DATABASE_URL`; `cmd/migrate` and `cmd/seed` use the migration URL.
- [ ] **Step 4: Add config validation** that refuses to start the API in production with `AUTO_MIGRATE=true` when the runtime and migration URLs are the same or the migration URL is absent; `cmd/migrate` always requires the privileged URL.
- [ ] **Step 5: Run `go test ./tests/config ./tests/utils -count=1` and `go vet ./internal/config ./cmd/...`.**
- [ ] **Step 6: Commit the verified connection split** with a conventional commit and the required Copilot co-author trailer.

### Task 2: Provisioning the non-superuser runtime role

**Files:**
- Create: `backend/database/local/provision-runtime-role.sql`
- Modify: `docker-compose.yml`
- Create: `backend/internal/database/migrations/019_runtime_role_grants.sql`
- Test: `backend/tests/repository/runtime_role_test.go`
- Modify: `docs/dev-docs/local-testing-runbook.md`

**Interfaces:**
- Consumes: `DATABASE_URL` and `MIGRATION_DATABASE_URL` from Task 1.
- Produces: a local `bookkeeper_app` role with `LOGIN`, `NOSUPERUSER`, and no table ownership; migration-time grants for the tables and sequences the API requires.

- [ ] **Step 1: Add a runtime-role integration test** that connects through `TEST_RUNTIME_DATABASE_URL` and asserts `rolsuper = false`, the role does not own application tables, and required CRUD grants are present.
- [ ] **Step 2: Run the focused integration test** with a local PostgreSQL instance; confirm it fails before provisioning exists.
- [ ] **Step 3: Add local provisioning** that reads the runtime password from an environment variable and never stores production credentials in SQL or Compose.
- [ ] **Step 4: Add the Goose grant migration** for the pre-provisioned `bookkeeper_app` role, including default privileges for later application tables; fail clearly if the role is missing.
- [ ] **Step 5: Run the migration and role test** with separate owner/runtime DSNs and confirm the API role cannot alter schema or create roles.
- [ ] **Step 6: Commit the role and grants** with the required trailer.

### Task 3: Making RLS fail closed with explicit data-access scopes

**Files:**
- Modify: `backend/internal/database/connection.go`
- Modify: `backend/internal/database/migrations/019_runtime_role_grants.sql`
- Create: `backend/internal/database/migrations/020_strict_tenant_rls.sql`
- Modify: `backend/internal/repository/auth_repo.go`
- Modify: `backend/internal/repository/audit_repo.go`
- Modify: `backend/internal/repository/subscription_repo.go`
- Modify: `backend/internal/api/handler/system_admin_handler.go`
- Modify: `backend/internal/api/handler/tenant_inspect_handler.go`
- Test: `backend/tests/repository/tenant_rls_test.go`

**Interfaces:**
- Consumes: runtime-role grants from Task 2.
- Produces: explicit `WithTenantHierarchyTx(ctx, rootTenantID, fn)` and `WithPlatformTx(ctx, fn)` paths alongside `WithTenantTx`; credential-token reads use a transaction scoped to the presented token hash, not a generic unscoped transaction.

- [ ] **Step 1: Add failing RLS tests** for missing context, a different tenant, an authorized tenant hierarchy, a refresh/reset token hash, and Product Owner-only platform access.
- [ ] **Step 2: Run the RLS tests** with `TEST_RUNTIME_DATABASE_URL` and verify unscoped and cross-tenant cases fail.
- [ ] **Step 3: Add the explicit transaction-scope helpers**; set transaction-local context only from trusted server-side code, never from request headers or bodies.
- [ ] **Step 4: Replace fail-open policies** on `users`, `refresh_tokens`, `password_reset_tokens`, `audit_logs`, `subscriptions`, `subscription_payments`, and `approval_requests` with policies that require an explicit tenant/hierarchy, platform, or token-hash scope.
- [ ] **Step 5: Migrate affected repository operations** away from direct unscoped pool access; preserve login, refresh, password reset, session, MFA, audit hierarchy, and Product Owner workflows.
- [ ] **Step 6: Run `go test ./tests/repository ./tests/service ./tests/api/handler -run 'Test.*(RLS|Identity|Refresh|PasswordReset|Audit|Platform)' -count=1`** with both test DSNs and verify the scoped cases pass.
- [ ] **Step 7: Commit the fail-closed RLS change** with the required trailer.

### Task 4: Enforcing route-level least privilege

**Files:**
- Modify: `backend/internal/api/router.go`
- Test: `backend/tests/api/router_test.go`
- Modify: `docs/dev-docs/auth-workflow-contracts.md`
- Modify: `docs/dev-docs/spec-vs-implementation.md`

**Interfaces:**
- Consumes: the existing role permissions in `backend/internal/models/auth.go` and explicit DB scopes from Task 3.
- Produces: a tested route-to-permission matrix for hierarchy, journal, approval, subscription, audit, and Product Owner operations; no new role capabilities are introduced.

- [ ] **Step 1: Add table-driven router tests** for anonymous users, roles with and without the relevant existing permission, cross-tenant object IDs, and expired-subscription writes.
- [ ] **Step 2: Run the focused router tests** and verify missing-permission cases fail before route changes.
- [ ] **Step 3: Add the required `RequirePermission` or `RequireAnyPermission` middleware** to currently auth-only reads that expose hierarchy, journals, approvals, payments, or tenant metadata; preserve self-scoped plan/current-subscription reads used by the workspace.
- [ ] **Step 4: Verify Product Owner-only routes** remain denied to Firm Admin tokens and are backed by `WithPlatformTx`, not an empty tenant context.
- [ ] **Step 5: Run `go test ./tests/api ./tests/middleware -count=1` and update the active contracts** with the exact route matrix.
- [ ] **Step 6: Commit the tested route matrix** with the required trailer.

## Integration validation

- Run `go test -count=1 ./tests/...` and `go vet ./...` from `backend`.
- Run the repository integration tests with both `TEST_DATABASE_URL` (migration role) and `TEST_RUNTIME_DATABASE_URL` (application role); do not report skipped RLS tests as passing.
- Confirm `AUTO_MIGRATE=false` works with `go run ./cmd/migrate`, then starts the API with the non-superuser runtime URL.
