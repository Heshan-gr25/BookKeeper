# Repository and Dependency Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fast-forward the local auth-workflow branch and apply a tested, compatible dependency refresh without losing local work.

**Architecture:** First reconcile the local worktree with its matching remote branch. Then isolate dependency changes on a scoped branch from current `develop`, updating frontend and backend dependency graphs in separate verified steps.

**Tech Stack:** Git, pnpm, Go modules, Next.js, Go.

**Spec:** [Repository and Dependency Refresh](./2026-12-15-repo-sync-dependency-refresh-design.md)

## Global Constraints

- Preserve the local `AGENTS.md` additions and local-only development documents.
- Keep the remote completed versions of the overlapping receipt-safeguard documents active; retain local copies outside the repository.
- Do not upgrade frontend packages across their declared semver ranges or take major-version migrations in this pass.
- Do not mass-upgrade unrelated Go indirect dependencies solely because `go list -m -u all` reports a newer version.
- Do not edit frozen specification documents under `docs/01.*`–`docs/06.*`.
- Stage only files produced by this plan; never stage the user's local documents or `AGENTS.md`.
- Follow the repository's scoped-branch workflow and merge only after verification.

## Review Focus

- A fast-forward must not overwrite any local files; preserve overlapping docs before updating the branch.
- The remote receipt plan marks completed work; the active copy must remain the remote version.
- Frontend lockfile updates must remain within the existing `web/package.json` ranges.
- Backend updates must keep Chi on v5 and CORS on v1; other unrelated major migrations are out of scope.
- Dependency changes must pass project checks before they are committed or merged.

---

### Task 1: Fast-forward and preserve local work

**Files:**
- Keep local changes: `AGENTS.md`
- Keep local-only files: `docs/dev-docs/2026-12-15-approval-audit-plan.md`, `docs/dev-docs/PROJECT_STATUS_UPDATE.md`, `docs/dev-docs/RBAC_TEST_COVERAGE_ANALYSIS.md`
- Preserve outside the worktree: local copies of the receipt design and plan

**Interfaces:**
- Consumes: current branch `fix/auth-workflow-alignment` and `origin/fix/auth-workflow-alignment`.
- Produces: local feature branch fast-forwarded to the remote, with local-only work preserved.

- [x] **Step 1: Back up and move the two overlapping local receipt documents** to the session files area; verify both backups are readable before moving the originals.
- [x] **Step 2: Fast-forward the current branch** with `git merge --ff-only origin/fix/auth-workflow-alignment`.
- [x] **Step 3: Confirm the remote receipt documents are active**, the local-only documents and `AGENTS.md` edits remain, and `git rev-list --left-right --count HEAD...origin/fix/auth-workflow-alignment` returns `0 0`.

### Task 2: Refresh frontend dependencies

**Files:**
- Modify: `web/pnpm-lock.yaml`
- Verify unchanged: `web/package.json`

**Interfaces:**
- Consumes: existing semver ranges in `web/package.json`.
- Produces: updated lockfile resolving the newest versions allowed by those ranges.

- [x] **Step 1: Run `pnpm update` from `web/`** without `--latest`; if it rewrites manifest ranges, restore them and run `pnpm install --lockfile-only`.
- [x] **Step 2: Verify `web/package.json` is unchanged** and inspect the lockfile diff for major-version changes or unrelated packages.
- [x] **Step 3: Run frontend validation** from `web/`: `pnpm test`, `pnpm type-check`, `pnpm lint`, and `pnpm build`.
- [x] **Step 4: Rebuild the web container** with `docker compose up -d --build web`.

### Task 3: Refresh backend dependencies

**Files:**
- Modify: `backend/go.mod`
- Modify: `backend/go.sum`

**Interfaces:**
- Consumes: current backend module graph.
- Produces: updated compatible Go dependencies; Chi remains v5 and CORS remains v1.

- [x] **Step 1: Update the direct dependencies with available compatible releases** using `go get github.com/go-chi/chi/v5@v5.5.0 github.com/go-chi/cors@v1.2.2` from `backend/`.
- [x] **Step 2: Run `go mod tidy`** and review the resulting module diff for unrelated or breaking changes.
- [x] **Step 3: Review indirect updates** introduced by the direct upgrades; keep unrelated candidates deferred for a separate, tested update.
- [x] **Step 4: Run backend validation** from `backend/`: `go test -count=1 ./tests/...` and `go vet ./...`.

### Task 4: Commit verified dependency changes for review

**Files:**
- Review: `web/pnpm-lock.yaml`, `backend/go.mod`, `backend/go.sum`
- Include: `docs/dev-docs/2026-12-15-repo-sync-dependency-refresh-design.md` and this plan

**Interfaces:**
- Consumes: verified frontend and backend changes from Tasks 2 and 3.
- Produces: scoped dependency-refresh commit on a branch based on latest `develop`, ready for whole-branch review.

- [x] **Step 1: Run `git diff --check` and inspect `git status --short --branch`**; confirm no user-local files are staged.
- [x] **Step 2: Run `git fetch --all --prune`, then create `chore/compatible-dependency-refresh` from the already fast-forwarded `develop`.**
- [x] **Step 3: Re-run frontend and backend validation on the `develop`-based branch.**
- [x] **Step 4: Commit only the verified dependency files and approved project documentation.**
