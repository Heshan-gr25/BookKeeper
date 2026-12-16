# Saved workspace integration

The preserved local snapshot is `chore/save-local-changes-20261216` at `84ffa14`. Integration starts from develop commit `6b1577f` and merges that snapshot without rewriting either history.

The user confirmed that local behavior is authoritative for conflicts. This retains configurable branch-admin self-approval, branch capability overrides, local invoice/payment and report routes, and the local responsive workspace. Develop additions outside conflicting behavior remain, including atomic audit operations and invitation cancellation. Some develop restrictions on password resets, ancestor suspension, destination subscriptions, and creator/self-approval are superseded by the local implementation; this is an explicit integration decision, not a claim that the implementations are equivalent.

## Migration histories

The branches reused versions 19 and 23-26 for different changes. Remove the redundant local version-19 journal trigger fix (already present at develop version 23), and place local branch capabilities, suppliers/bills, governance policies, and practical controls at versions 29-32. These migrations use idempotent creation to support the existing local database.

Versions 26-28 require Goose section annotations; version 28 also requires statement blocks. Version 33 reapplies the compatible invoice line-total constraint, journal-header trigger fix, and tenant policies for local databases whose recorded 23-26 versions meant something else. It is also safe after the develop migrations. Provision `bookkeeper_app` before migrations on a fresh database, as required by version 25. Existing local development uses its configured owner connection; moving that environment to the runtime role is separate work.

Audit fixture cleanup now retains audited users/tenants in disposable integration databases, because audit records cannot be deleted or changed by cascading cleanup. The logout test uses a unique refresh token so repeated runs remain independent.

## Recovery

The saved branch restores code only. Database and environment backups are stored locally under the ignored `backups/before-saved-workspace-integration-*` directory before restarting. Do not commit backups or environment files. Restore a database backup into a separate database when reverting code; newer migrations and audit protections cannot be undone by switching branches.

## Validation

- Backend: `go test -p 1 -count=1 ./...` passes with isolated PostgreSQL 15 and separate owner/runtime connections; `go vet ./...` passes.
- All migrations apply on a fresh test database. A PostgreSQL 18 restore of the current local database upgrades from version 26 to 33 successfully.
- Frontend: 80 tests pass; production build and type-check pass; lint has no errors (existing warnings remain).
- The CI workflow retains develop's isolated database and separate runtime-role setup so database tests run in GitHub Actions.
