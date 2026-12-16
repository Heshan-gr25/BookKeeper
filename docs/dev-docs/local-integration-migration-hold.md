# Integration migration hold — 2026-12-16

**Local review only. Do not deploy or run migrations against shared/Neon databases.**

The original local runtime-role branch and remote sales branch used conflicting Goose version numbers.
For a fresh, isolated disposable database the review candidate uses:

- 017 subscription entitlements (existing)
- 018 audit hierarchy scope (existing)
- 019 journal header delete
- 020 user invitations
- 021 user scope
- 023 invoice type (provisional)
- 024 invoice payment requests (provisional)
- 025 runtime-role grants (provisional)

These assignments are NOT a migration plan for existing databases. Establish exactly
which scripts were applied by inspecting both migration history and actual schema,
then finalize new forward-only migrations with the team. Never rewrite applied scripts,
delete version records, or run provisional versions against shared data.

The serving API must use a separately provisioned least-privilege database role.
Migration/seed credentials must be separate; configure them locally in environment
variables. The Compose merge preserves the runtime branch's database settings and
the platform branch's audit, email and public URL settings. No credential values
are included in this note.

Run neither the server nor Docker Compose with a shared database URL until the
migration review is complete. Do not push or merge to develop until the actual
local source, test results, migration history and secrets review have been approved.
