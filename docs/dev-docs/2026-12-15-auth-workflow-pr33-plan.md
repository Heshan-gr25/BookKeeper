# Auth Workflow PR #33 Validation Plan

> **For agentic workers:** Follow the approved worktree integration design. Keep the work isolated from dirty worktrees and use focused tests before broader validation.

**Goal:** Validate the open auth, audit, approval, and subscription workflow PR against current `develop` and identify any blocking defects before it is merged.

**Architecture:** Validate the existing PR branch in a clean worktree, merge the latest `origin/develop` into an isolated validation branch, and review the complete diff as one change. Run the existing backend and frontend suites; make only focused, test-backed fixes for confirmed blockers, then update the existing PR branch through a fast-forward push.

**Tech Stack:** Go 1.22+, Chi, PostgreSQL/pgx, Next.js 14, TypeScript, pnpm, Vitest.

**Spec:** [2026-12-15-worktree-integration-design.md](./2026-12-15-worktree-integration-design.md)

## Global Constraints

- Start from freshly fetched `origin/develop` and `origin/fix/auth-workflow-alignment` in a clean, isolated worktree.
- Never switch, merge, or rebase in a worktree with uncommitted changes.
- Keep backend tests in `backend/tests/` and frontend tests in `web/tests/`.
- Derive tenant identity from authenticated context; use tenant-scoped transactions and preserve RLS.
- Keep audit action values uppercase and return errors for failed critical audit writes.
- Preserve journal workflow invariants: only posted entries affect the GL, posted entries are immutable, and every entry balances.
- Do not push directly to `develop`, force-push, or bypass required review/checks.
- Do not modify or clean up the password-policy worktree in this phase.

## Review Focus

1. Journal and approval states remain synchronized across submit, approve, reject, cancel, and post; concurrent transitions are atomic. Verify `TestJournalApprovalWorkflowKeepsStatesConsistent` and `TestJournalApprovalRepositoryKeepsConcurrentTransitionsConsistent`.
2. Self-approval and invalid journal references are rejected consistently across both route families. Verify `TestJournalApprovalRejectsSelfApprovalOnBothRoutes` and `TestJournalApprovalRejectsMissingOrCrossTenantEntry`.
3. Critical audit failures prevent success or partial transitions, and action casing stays valid. Verify `TestCriticalMutationReturnsAuditFailure`, `TestJournalAuditFailureRollsBackTransition`, and `TestJournalWorkflowAuditActionsUseUppercaseVocabulary`.
4. Authentication keeps refresh tokens in scope-specific HttpOnly cookies and revalidates current identity and tenant hierarchy. Verify `TestLoginAndRefreshUseScopeSpecificHttpOnlyCookies`, `TestRefreshFailureDoesNotClearCookie`, and `TestVerifyAccessIdentityChecksCurrentUserAndTenantHierarchy`.
5. Subscription entitlements and expiry consistently enforce read-only behavior and invalidate cached access. Verify `TestSubscriptionServiceHasFeatureFailsClosed`, `TestExpiredSubscriptionReturnsPaymentRequiredBeforeFeatureGate`, and `TestCachedSubscriptionCheckerDoesNotReturnStaleDecisionAfterInvalidation`.

---

## File Structure

- Backend behavior: `backend/internal/api/handler/`, `backend/internal/api/router.go`, `backend/internal/middleware/`, `backend/internal/service/`, and `backend/internal/repository/`.
- Backend contracts: `backend/internal/models/`.
- Backend verification: `backend/tests/api/`, `backend/tests/middleware/`, `backend/tests/models/`, `backend/tests/repository/`, `backend/tests/service/`, and `backend/tests/utils/`.
- Frontend workflow: `web/app/(dashboard)/approvals/page.tsx`, `web/components/app-dashboard.tsx`, `web/components/layout/dashboard-shell.tsx`, and `web/hooks/use-workspace-queries.ts`.
- Frontend API and validation: `web/lib/api/` and `web/lib/subscription-access.ts`.
- Frontend verification: `web/tests/api-http.test.ts` and `web/tests/subscription-access.test.ts`.

### Task 1: Prepare an isolated validation branch

**Files:**
- No source files; create a clean worktree at `C:\D\Gargantua\Projects\BookKeeper\Book-Keeper-Workspace.worktrees\auth-workflow-validation`.

**Interfaces:**
- Consumes: `origin/fix/auth-workflow-alignment` and `origin/develop`.
- Produces: local branch `fix/auth-workflow-alignment-validation`, based on the PR head and merged with current `origin/develop`.

- [ ] **Step 1: Fetch and verify remote refs**

Run: `git fetch --all --prune`

Then verify the PR head, base, and divergence:

Run: `git rev-list --left-right --count origin/develop...origin/fix/auth-workflow-alignment`

Run: `gh pr view 33 --repo Sahan-gr25/BookKeeper --json state,baseRefName,headRefName,headRefOid`

Expected: PR is open, base is `develop`, head is `fix/auth-workflow-alignment`, and the head SHA equals `git rev-parse origin/fix/auth-workflow-alignment`. Stop if either remote ref moved unexpectedly.

- [ ] **Step 2: Create the isolated validation worktree**

Run: `git worktree add -b fix/auth-workflow-alignment-validation C:\D\Gargantua\Projects\BookKeeper\Book-Keeper-Workspace.worktrees\auth-workflow-validation origin/fix/auth-workflow-alignment`

Expected: the new worktree is clean and its `HEAD` equals `origin/fix/auth-workflow-alignment`.

- [ ] **Step 3: Merge the current integration branch**

Run from the validation worktree: `git merge --no-ff --no-edit origin/develop`

Expected: merge succeeds or reports explicit conflicts. If conflicts occur, inspect base/PR/develop versions and resolve only with behavior-preserving changes; never select an entire side automatically.

### Task 2: Review the complete PR diff

**Files:**
- Review the 65 files changed by PR #33, prioritizing the files in the Review Focus and File Structure sections.
- Test references: the named backend tests above, `web/tests/api-http.test.ts`, and `web/tests/subscription-access.test.ts`.

**Interfaces:**
- Consumes: Task 1 validation branch.
- Produces: a concise list of confirmed findings, each tied to affected behavior, evidence, and an existing or proposed regression test.

- [ ] **Step 1: Inspect the complete diff and test coverage**

Run: `git diff --check origin/develop...HEAD`

Review the changed handlers, services, repositories, middleware, API clients, and tests together. Confirm each Review Focus invariant has a test exercising the relevant failure path.

Expected: no unexplained whitespace errors, missing test coverage for a critical invariant, or behavior regressions. Record findings; do not make speculative changes.

- [ ] **Step 2: Decide whether a targeted fix is needed**

For each confirmed functional defect, add the smallest regression test in the existing test package and verify it fails before changing implementation. If the fix would alter product policy or exceed this PR's auth/workflow scope, stop and ask for a separate design approval.

- [ ] **Step 3: Implement only confirmed fixes**

Change only the source files implicated by the failing regression tests. Run each focused test again and confirm it passes before proceeding to the full suites.

Expected: every fix is directly tied to a confirmed finding; no speculative or unrelated refactoring is included.

### Task 3: Run backend and frontend validation

**Files:**
- Backend suites under `backend/tests/`.
- Frontend suites under `web/tests/`.

**Interfaces:**
- Consumes: reviewed validation branch, with any approved focused fixes.
- Produces: passing test, vet, type-check, lint, and build results, or explicit failure details.

- [ ] **Step 1: Run focused backend tests**

Run from `backend`:

`go test ./tests/service ./tests/repository ./tests/api ./tests/api/handler ./tests/middleware -run 'TestJournalApproval|TestApproval|TestCriticalMutation|TestJournalAudit|TestJournalWorkflow|TestLoginAndRefresh|TestRefresh|TestVerifyAccessIdentity|TestSubscriptionService|TestExpiredSubscription|TestCachedSubscriptionChecker' -count=1`

Expected: PASS; database-backed tests skip only when their documented database configuration is absent.

- [ ] **Step 2: Run the full backend suite**

Run from `backend`: `go test -count=1 ./tests/...`

Expected: PASS.

- [ ] **Step 3: Run focused frontend tests**

Run from `web`: `pnpm test -- api-http.test.ts subscription-access.test.ts`

Expected: PASS.

- [ ] **Step 4: Run full frontend checks**

Run from `web`: `pnpm test`; `pnpm type-check`; `pnpm lint`; `pnpm build`

Expected: each command exits successfully. Report existing lint warnings separately; do not treat warnings as errors unless the command fails.

- [ ] **Step 5: Run backend vet**

Run from `backend`: `go vet ./...`

Expected: PASS with no reported issues.

- [ ] **Step 6: Rebuild the web container**

Run from the repository root: `docker compose up -d --build web`

Expected: the `bookkeeper-web` container starts with the validated build and the local web endpoint responds successfully.

### Task 4: Update PR #33 safely

**Files:**
- No additional files beyond the reviewed PR diff and any approved focused fixes.

**Interfaces:**
- Consumes: green validation branch.
- Produces: updated PR #33 branch, ready for human review and GitHub-required checks.

- [ ] **Step 1: Verify the final tree and commit any approved fixes**

Confirm the merge commit contains only the latest develop integration. If source fixes were made, stage only reviewed files and create focused conventional commits with the required Copilot co-author trailer.

Expected: `git status --short` shows no unintended or uncommitted files.

- [ ] **Step 2: Push as a fast-forward to the existing PR branch**

Run from the validation worktree: `git push origin HEAD:refs/heads/fix/auth-workflow-alignment`

Expected: push succeeds without force. If rejected because the remote moved, fetch and inspect; never force-push.

- [ ] **Step 3: Confirm GitHub review and checks**

Run: `gh pr view 33 --repo Sahan-gr25/BookKeeper --json state,mergeable,reviewDecision,statusCheckRollup`

Expected: PR remains open, is mergeable, required checks pass, and the required human review is recorded. Do not merge while review or required checks are outstanding.

## Deferred follow-up

After PR #33 lands, verify password-policy behavior on the updated `develop` using `go test -count=1 ./tests/utils -run TestPasswordPolicyAndBcrypt` and `pnpm test -- validation.test.ts`. Current comparison shows the password UI, schemas, reset flow, and tests already on `origin/develop`; do not import the stale password-policy worktree unless a unique missing improvement is demonstrated. Any such improvement requires a separate focused plan and PR.
