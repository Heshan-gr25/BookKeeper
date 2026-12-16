# Task 1 Report: Separating Runtime and Migration Database Connections

## State

Completed and committed on `feat/auth-admin-mvp`. No migration was added.

## Implementation

- Added `Config.MigrationDatabaseURL`, sourced from `MIGRATION_DATABASE_URL`.
- Left `Config.DatabaseURL` as the API runtime connection. A missing migration URL falls back to the runtime URL only in development; other environments keep it empty.
- Added server configuration validation: when production automatic migrations are enabled, a migration URL must be set and must differ from the runtime URL.
- Updated server startup to apply automatic migrations using the migration connection first, close it, and only then open the serving pool with `DATABASE_URL`.
- Updated `cmd/migrate` to require and use the explicit migration URL. Updated `cmd/seed` to use that URL as well.
- Added the migration URL to the Docker backend environment with a development-oriented local default.
- Updated the local testing runbook with the connection split and recommended separate migration/API startup (`AUTO_MIGRATE=false`).
- Added config tests for explicit URL selection, development-only fallback, production behavior, and configuration validation.

## Files Changed

- `backend/internal/config/config.go`
- `backend/cmd/server/main.go`
- `backend/cmd/migrate/main.go`
- `backend/cmd/seed/main.go`
- `backend/tests/config/config_test.go`
- `docker-compose.yml`
- `docs/dev-docs/local-testing-runbook.md`

## Tests and Validation

Commands were run from `backend` unless otherwise noted:

| Command | Result |
|---|---|
| `gofmt -w internal/config/config.go cmd/server/main.go cmd/migrate/main.go cmd/seed/main.go tests/config/config_test.go` | Passed |
| `go test ./tests/config -run TestMigrationDatabaseURL -count=1` | Passed: `ok .../backend/tests/config 0.016s` |
| `go test ./tests/config ./tests/utils -count=1` | Passed: config `0.028s`; utils `0.741s` |
| `go vet ./internal/config ./cmd/...` | Passed; no diagnostics |
| `git diff --check` | Passed; no whitespace errors |

Focused/full Task 1 test summary: focused migration-URL config test passed; the specified config/utils suite and Go vet checks passed.

## Self-Review

- Confirmed server migration execution precedes opening the runtime pool, and migrations, seed, and API queries use their designated URLs.
- Confirmed standalone migration and seed commands fail clearly when `MIGRATION_DATABASE_URL` is absent.
- Confirmed production with `AUTO_MIGRATE=false` does not require the migration URL for API startup, preserving the separate migration workflow.
- Confirmed only the seven Task 1 implementation files listed above were included in the commit. The separate `docs/dev-docs/2026-12-15-admin-workflows-plan.md` change remained uncommitted and untouched.

## Concerns

- Validation compares URL strings; it does not establish whether the configured database roles are truly privileged/non-superuser, nor detect different URL strings that resolve to the same database role. Role provisioning and runtime-role verification remain for later plan tasks.
- Local Docker defaults intentionally permit the same development database URL for both connections. Production credentials remain external secrets and must be configured as distinct runtime and migration connections.
- No live database migration or role-permission test was run as part of this config/connection task.

## Commit

`0755b01 feat: separate runtime and migration database connections`

## Report File

`C:\D\Gargantua\Projects\BookKeeper\Book-Keeper-Workspace.worktrees\auth-admin-mvp\.superpowers\sdd\2026-12-15-auth-tenant-isolation-plan\task-1-report.md`

## Round 1 Fix Addendum

### Fix Details

- Restricted the local `DefaultDatabaseURL` runtime fallback to `APP_ENV=development`; an unset or blank `DATABASE_URL` now remains empty in production and other non-development environments.
- Added server configuration validation requiring a nonblank runtime `DATABASE_URL` before server startup can connect to either database. This applies even when `AUTO_MIGRATE=false`.
- Added focused tests proving the missing production runtime URL is rejected with `AUTO_MIGRATE=false`, the development runtime/migration defaults remain available, and a valid production runtime URL remains accepted with automatic migrations disabled.

### Files Changed by This Fix

- `backend/internal/config/config.go`
- `backend/tests/config/config_test.go`

### Commands and Exact Results

Run from `backend`:

| Command | Result |
|---|---|
| `gofmt -w internal/config/config.go tests/config/config_test.go` | Passed |
| `go test ./tests/config -count=1` | Passed: `ok github.com/GargantuaSoftwareSolutions/book-keeper/backend/tests/config 0.016s` |
| `go vet ./internal/config ./cmd/...` | Passed: exit code 0, no diagnostics |
| `git diff --check` | Passed: no whitespace errors |

### Fix Self-Review and Concerns

- Confirmed `cmd/server` calls `ValidateServer` before migration or runtime database connections, so an absent production `DATABASE_URL` fails with `DATABASE_URL is required for API runtime` before either connection is attempted.
- Confirmed production `AUTO_MIGRATE=false` still starts validation successfully when a runtime URL is supplied, without requiring a migration URL.
- No additional concerns identified for this finding; runtime-role privilege verification remains outside this specific fix.

### Fix Commit

`fix: require explicit production runtime database URL`
