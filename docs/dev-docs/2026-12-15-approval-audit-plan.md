# Approval and Audit Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make journal approval/posting consistent with ledger state, enforce separation of duties on every route, and prevent critical audit events from being silently lost.

**Architecture:** Route journal submissions and transitions through one application workflow backed by atomic journal/approval persistence. Treat the journal entry as the ledger source of truth; audit critical state changes in the same transaction.

**Tech Stack:** Go 1.22+, Chi, PostgreSQL/pgx, Goose migrations, Next.js, TanStack Query, Vitest.

**Spec:** [2026-12-15-auth-workflow-alignment-design.md](./2026-12-15-auth-workflow-alignment-design.md)

## Global Constraints

- Posted journal entries are immutable; corrections use reversing or adjusting entries.
- A submitter cannot approve their own request except firm admins and product owners.
- Every tenant-scoped repository operation uses authenticated tenant context and `db.WithTenantTx`.
- Audit action values remain uppercase and follow the existing action vocabulary.
- Tests belong in `backend/tests/` and `web/tests/`.
- Goose migrations include Up and Down sections; PL/pgSQL blocks use StatementBegin/StatementEnd.
- Do not edit frozen specification documents under `docs/01.*`–`docs/06.*`.
- Commit each verified task on the scoped branch; never push directly to `main`.

## Review Focus

- Posting an approval request changes the real journal state in the same transaction.
- Concurrent approve/post requests cannot make approval and journal states disagree.
- The submitter tries to approve through either `/approvals` or `/journals`; both paths enforce the same exception policy.
- An approval references a missing or cross-tenant journal; reject it without mutation.
- Audit persistence fails during a critical transition; the transition must not return success or leave partial state.

---

### Task 1: Create one journal workflow for approval and posting

**Files:**
- Modify: `backend/internal/service/approval_service.go`
- Modify: `backend/internal/service/journal_service.go`
- Modify: `backend/internal/repository/approval_repo.go`
- Modify: `backend/internal/repository/journal_repo.go`
- Modify: `backend/internal/api/handler/approval_handler.go`
- Modify: `backend/internal/api/handler/journal_handler.go`
- Modify: `backend/internal/api/router.go`
- Test: `backend/tests/service/approval_workflow_test.go`
- Test: `backend/tests/repository/journal_approval_repo_test.go`
- Test: `backend/tests/api/router_test.go`

**Interfaces:**
- Produces: a shared journal workflow application service used by both `/approvals/{id}/...` and `/journals/{id}/...` transition handlers.
- Journal `draft → pending_approval → approved → posted` is authoritative; related approval queue records are synchronized atomically.
- Until a persisted workflow is integrated, only `journal_entry` is accepted for approval submission; other entity types return a clear unsupported-workflow error.

- [ ] **Step 1: Add failing service/repository contract tests**

Add `TestJournalApprovalWorkflowKeepsStatesConsistent` for submission, approval, rejection/resubmission, cancellation, and posting. Add `TestJournalApprovalRejectsSelfApprovalOnBothRoutes` and `TestJournalApprovalRejectsMissingOrCrossTenantEntry`. Add a PostgreSQL-backed repository test proving concurrent transitions leave journal, queue, and audit state consistent; skip only when the test database is not configured. Add `TestUnsupportedApprovalEntityRejected`.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `cd backend; go test ./tests/service ./tests/api -run 'TestJournalApproval|TestUnsupportedApproval' -count=1`
Expected: FAIL because approval transitions currently update only `approval_requests`.

- [ ] **Step 3: Implement a shared transactional workflow**

Use one service/repository boundary for both route families. In one tenant transaction, validate the expected journal state, separation of duties, and linked queue state; update both records or neither. Make both HTTP route families delegate to this boundary.

- [ ] **Step 4: Run focused and backend tests**

Run: `cd backend; go test ./tests/models ./tests/api -count=1; go test -count=1 ./tests/...`
Expected: PASS; posting is observable on the journal entry and all paths share the same authorization/state rules.

- [ ] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `fix(approvals): synchronize journal workflow state` message.

### Task 2: Make critical audit events reliable

**Files:**
- Modify: `backend/internal/service/audit_service.go`
- Modify: `backend/internal/service/auth_service.go`
- Modify: `backend/internal/service/approval_service.go`
- Modify: `backend/internal/service/journal_service.go`
- Modify: `backend/internal/service/subscription_service.go`
- Modify: `backend/internal/repository/audit_repo.go`
- Modify: `backend/internal/repository/approval_repo.go`
- Modify: `backend/internal/repository/journal_repo.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Modify: `backend/internal/repository/subscription_repo.go`
- Test: `backend/tests/service/audit_service_test.go`
- Test: `backend/tests/repository/audit_workflow_repo_test.go`
- Test: `backend/tests/api/handler/auth_handler_test.go`

**Interfaces:**
- Produces: critical mutation methods return audit persistence errors instead of discarding them.
- Journal/approval state and audit rows commit atomically.
- Explicit logout writes `AUTH.LOGOUT`; existing logout-all behavior remains.

- [ ] **Step 1: Add failing audit reliability tests**

Add `TestCriticalMutationReturnsAuditFailure` and `TestJournalAuditFailureRollsBackTransition`. Add `TestLogoutWritesAuditEvent` and action-casing assertions. Use a fake audit store for service errors and a PostgreSQL-backed repository test for transactional rollback, skipped only when the test database is not configured.

- [ ] **Step 2: Run focused tests and verify failure**

Run: `cd backend; go test ./tests/service ./tests/api/handler -run 'Test.*Audit|Test.*Logout' -count=1`
Expected: FAIL because services currently ignore audit errors and single logout is not logged.

- [ ] **Step 3: Implement atomic audit writes and explicit error propagation**

For journal transitions, write audit records within the repository transaction. For other in-scope security/user/tenant/subscription mutations, ensure errors are surfaced and do not claim a successful audited operation when audit persistence fails. Keep failed-login audit best-effort only if the authentication error contract remains generic.

- [ ] **Step 4: Run focused and backend tests**

Run: `cd backend; go test ./tests/service ./tests/api/handler -count=1; go test -count=1 ./tests/...`
Expected: PASS; critical successful changes always have audit records, and audit failures are observable.

- [ ] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `fix(audit): persist critical events with workflow changes` message.

### Task 3: Wire the approval queue to live workflow mutations

**Files:**
- Create: `web/app/(dashboard)/approvals/page.tsx`
- Modify: `web/lib/api/workspace.ts`
- Modify: `web/lib/api/types.ts`
- Modify: `web/hooks/use-workspace-queries.ts`
- Modify: `web/components/app-dashboard.tsx`
- Modify: `web/components/layout/dashboard-shell.tsx`
- Test: `web/tests/api-http.test.ts`

**Interfaces:**
- Produces: typed submit/approve/reject/post/cancel/resubmit API methods and React Query mutations invalidating the approval and journal keys.
- The live approval route uses the shared `DashboardShell`; local preview state is not presented as a completed server action.

- [ ] **Step 1: Add failing API tests for approval mutation paths**

Mock `fetch` and assert route, HTTP method, request body, workspace auth scope, and error propagation for approval and journal transitions.

- [ ] **Step 2: Run frontend tests and verify failure**

Run: `cd web; pnpm test -- api-http.test.ts`
Expected: FAIL because live approval mutation functions are not available.

- [ ] **Step 3: Implement typed API calls, query mutations, and the live approval route**

Use existing primitives and query patterns. Remove or clearly segregate the dashboard’s fake approve action so it cannot be confused with a persisted approval.

- [ ] **Step 4: Run frontend validation**

Run: `cd web; pnpm test -- api-http.test.ts; pnpm type-check; pnpm lint`
Expected: PASS; build and restart the web container with `docker compose up -d --build web`.

- [ ] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `feat(approvals): connect queue to journal workflow` message.
