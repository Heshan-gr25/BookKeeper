# Task 2 Report: Provisioning the Non-Superuser Runtime Role

## State

Implemented and verified on `feat/auth-admin-mvp`. The implementation is committed.

## Implementation Details

- Added `backend/database/local/provision-runtime-role.sql` for local `psql` use.
  It reads `RUNTIME_DB_PASSWORD` from the process environment and exits with a
  clear error when it is absent or empty. It creates or tightens
  `bookkeeper_app` as a login role with no superuser, database-creation,
  role-creation, RLS-bypass, or inherited-role privileges. It refuses to
  continue if the runtime role already owns the application database, public
  schema, or public tables; it does not drop roles or alter existing `.env`
  files.
- Added migration `017_runtime_role_grants.sql`. It fails clearly unless
  `bookkeeper_app` has been provisioned, grants public-schema usage, CRUD on
  application tables and required sequence privileges, and sets corresponding
  defaults for objects created by the migration owner. It gives the API
  read-only access to `goose_db_version`, which the system-admin handler reads.
- Added a PostgreSQL integration test using separate `TEST_DATABASE_URL`
  (owner) and `TEST_RUNTIME_DATABASE_URL` connections. It verifies the actual
  runtime role, privilege flags and memberships, ownership boundaries,
  schema/database create permissions, application-table CRUD grants, sequence
  grants, migration-owner default grants, and read-only access to the Goose
  version table.
- Updated Compose to stop embedding local PostgreSQL credentials; the local DB
  profile receives its development values explicitly through the environment.
- Updated the local runbook with safe `.env` handling, role provisioning,
  separate owner/runtime URLs, and the focused integration-test command.

## Tests and Commands

Commands below ran in the Task 2 worktree. Final database validation used an
isolated PostgreSQL 15 container, a dedicated new volume, and distinct
owner/runtime DSNs. A fresh database reached migration version 17.

| Command/check | Result |
|---|---|
| `gofmt -w tests/repository/runtime_role_test.go` | Passed |
| Pre-provision `go test ./tests/repository -run TestRuntimeRolePrivileges -count=1 -v`, with the owner identity supplied as the runtime URL because `bookkeeper_app` did not yet exist | Failed as expected: rejected the non-runtime role |
| Pre-provision `go run ./cmd/migrate` | Failed as expected at migration 017 with the clear missing-`bookkeeper_app` error |
| `psql <owner-DSN> -v ON_ERROR_STOP=1 -f database\local\provision-runtime-role.sql`, without `RUNTIME_DB_PASSWORD` | Exited nonzero and reported that `RUNTIME_DB_PASSWORD` is required |
| Same provisioning command with a process-only local runtime password | Passed; role was created/tightened without storing the password in the repository |
| `go run ./cmd/migrate` on a fresh isolated database | Passed; migrations 001–017 applied |
| `go test ./tests/repository -run TestRuntimeRolePrivileges -count=1 -v`, with separate owner/runtime DSNs | Passed against a live `bookkeeper_app` connection |
| `go test -count=1 ./tests/...`, with both test DSNs set | Passed across all backend test packages; the runtime-role test ran, not skipped |
| `go vet ./...` | Passed |
| `go build ./cmd/server` | Passed; generated `backend\server.exe` was removed afterward |
| `docker compose --profile full config --quiet`, with database variables empty | Passed |
| `docker compose --env-file .env.example --profile local-db config --quiet` | Passed |
| `git diff --check` and `git show --check --stat --oneline HEAD` | Passed |

A no-DSN compile probe reported the integration test as skipped and was not
counted as a pass. The final focused and full-suite runs used live, separate
owner/runtime connections.

## Files Changed

- `backend/database/local/provision-runtime-role.sql`
- `backend/internal/database/migrations/017_runtime_role_grants.sql`
- `backend/tests/repository/runtime_role_test.go`
- `docker-compose.yml`
- `docs/dev-docs/local-testing-runbook.md`
- `.superpowers/sdd/2026-12-15-auth-tenant-isolation-plan/task-2-report.md`

The pre-existing modification to `task-1-report.md` was left unstaged and
uncommitted.

## Self-Review

- Confirmed `bookkeeper_app` was authenticated through the runtime DSN, was not
  a superuser or table/schema/database owner, had no role memberships, and
  lacked schema/database create privileges.
- Confirmed the runtime role could read the Goose version table but did not
  receive write privileges there.
- Confirmed the migration rejects an unprovisioned role and creates default
  table/sequence grants for the migration owner.
- Confirmed no credentials were added to SQL or Compose and no `.env` was
  created, overwritten, or modified.
- The temporary test container is stopped. Its dedicated volume remains
  intact; pre-existing containers and volumes were not removed or reused.

## Concerns

PostgreSQL default privileges are scoped to the role that creates future
objects. Keep `MIGRATION_DATABASE_URL` connected as the same owner role used by
Goose, and keep `TEST_DATABASE_URL` pointed at that owner so the integration
test can verify the grants. No unresolved architectural ambiguity remains.

## Commit(s)

- Implementation: `85d828d6c5b197513e2105fb638bc466df0fd779`
  (`feat(database): Provision non-superuser runtime role`)
- This report is committed separately as a documentation-only follow-up on the
  same task branch.
