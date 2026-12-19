# Repository and Dependency Refresh

## Intent

Bring the local auth-workflow branch in line with its remote, then reduce dependency
drift without losing the user's local work or taking unreviewed major-version changes.

## Goals

- Fast-forward `fix/auth-workflow-alignment` to `origin/fix/auth-workflow-alignment`.
- Keep the local `AGENTS.md` additions and local-only development documents.
- Use the remote completed versions of the overlapping receipt-safeguard documents.
- Update compatible frontend and backend dependencies in separate groups.
- Run the relevant tests and checks after each group.

## Non-goals

- Do not upgrade across major versions in this pass.
- Do not edit frozen specification documents under `docs/01.*`–`docs/06.*`.
- Do not discard or silently overwrite any local files.

## Approaches

1. **Chosen: preserve, fast-forward, then update in small groups.** This uses the
   remote branch that already contains current `develop`, preserves local-only work,
   and makes dependency regressions easier to isolate.
2. Rebase local history onto `develop`. Rejected because the matching remote feature
   branch already contains the local commits and the newer `develop` history; a
   fast-forward is simpler and avoids rewriting history.
3. Upgrade all dependencies, including major versions, at once. Rejected because it
   mixes breaking API migrations with routine updates and makes failures harder to
   diagnose.

## Design

First preserve the two local receipt documents that overlap with remote files, then
fast-forward the current branch and retain the remote completed versions at those
paths. Keep the local `AGENTS.md` changes and local-only documents intact. Update
frontend packages only within declared semver ranges, and update backend dependencies
in focused compatible-version groups. Run focused and project-level checks; defer
major-version migrations for separate review.

## Validation

Run backend tests and vet, frontend tests and type-check, and the frontend production
build as appropriate to the dependency changes. Review `git status` and diffs to
confirm user-local work remains preserved and only intended dependency files changed.
