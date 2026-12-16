# Authentication and Admin MVP System Validation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add repeatable browser-level validation for the supported authentication, role, admin, approval, audit, and subscription workflows and run the complete local stack checks.

**Architecture:** Keep backend permission and RLS assertions in Go integration tests; use Playwright only for critical user-visible journeys through the running Next.js and Go services. Run against an isolated local database with the non-superuser runtime role from the access-control plan.

**Tech Stack:** Go 1.22+, PostgreSQL 15+, Chi, Next.js 16.5.1, TypeScript, Playwright, Vitest, pnpm.

**Spec:** [Authentication and Admin MVP Completion Design](./2026-12-15-auth-admin-mvp-design.md)

## Global Constraints

- Keep backend tests in `backend/tests/` and frontend tests in `web/tests/`.
- The runtime DB test connection must be non-superuser and non-owner; migration setup uses a separate privileged test connection.
- Use only local test data and development credentials; never point end-to-end tests at production.
- Preserve the Product Owner, Firm Admin, Business Owner, Branch Admin, Accountant, Cashier, Salesperson, and Viewer role contracts.
- Preserve journal-only approvals, posted-journal immutability, audit attribution, and expired-subscription read-only behavior.
- After frontend changes, rebuild and restart the web container with `docker compose up -d --build web`.

## Review Focus

1. A page reports success despite an API 4xx/5xx or failed audit write; browser assertions must require visible failure states.
2. A role sees a navigation/action unavailable to its server permission; test workspace and admin role visibility against API denial.
3. An invite is invalid, expired, revoked, or already accepted; test the user-visible outcomes and ensure no account is created.
4. An expired subscription blocks ordinary writes but still allows supported billing/review actions; test both sides.
5. A cross-tenant identifier is submitted through a visible admin/workspace action; assert no foreign data or mutation is returned.

---

### Task 1: Adding a dedicated browser-test runner

**Files:**
- Modify: `web/package.json`
- Modify: `web/pnpm-lock.yaml`
- Create: `web/playwright.config.ts`
- Create: `web/tests/e2e/README.md`

**Interfaces:**
- Consumes: the running local web/API stack, configured test database, and development-only test accounts.
- Produces: `pnpm test:e2e` that runs only `web/tests/e2e/*.e2e.ts`, without being collected by Vitest.

- [ ] **Step 1: Add Playwright as a development dependency** and define `test:e2e`; do not change the existing `pnpm test` command.
- [ ] **Step 2: Add Playwright configuration** with a configurable local base URL, explicit test match, bounded timeout, and no production URL fallback.
- [ ] **Step 3: Add setup instructions** documenting the local PostgreSQL profiles, migration/runtime test URLs, and environment-only credentials.
- [ ] **Step 4: Install Chromium in the test environment** with `pnpm exec playwright install chromium` when it is not already available.
- [ ] **Step 5: Run `pnpm exec playwright --version` and `pnpm test`** to verify runner availability and unchanged Vitest collection.
- [ ] **Step 6: Commit the isolated test runner** with a conventional commit and the required Copilot co-author trailer.

### Task 2: Exercising Product Owner admin workflows end to end

**Files:**
- Create: `web/tests/e2e/admin-mvp.e2e.ts`
- Create: `web/tests/e2e/fixtures.ts`
- Modify: `web/playwright.config.ts`

**Interfaces:**
- Consumes: `/admin` login, Firm/Business/Branch management, invitation UI, audit UI, and their API endpoints from the admin-workflows plan.
- Produces: a browser scenario that signs in as Product Owner, creates a child tenant, issues an invitation, accepts it in a separate context, and verifies the resulting user/audit state.

- [ ] **Step 1: Add a failing browser test** for Product Owner-only admin login, Business/Branch creation, invitation creation, invite acceptance, and the resulting user row.
- [ ] **Step 2: Run `pnpm test:e2e -- admin-mvp.e2e.ts`** against the local full stack and verify missing workflow behavior is exposed.
- [ ] **Step 3: Add isolated browser contexts and cleanup** so the invitee and administrator have separate cookies and no fixture survives a failed run.
- [ ] **Step 4: Add negative assertions** for Firm Admin access to Product Owner-only routes, invalid/replayed invitation tokens, and surfaced API errors.
- [ ] **Step 5: Run the browser test twice consecutively** to verify it is deterministic and cleanup is idempotent.
- [ ] **Step 6: Commit the admin end-to-end tests** with the required trailer.

### Task 3: Verifying role, approval, audit, and subscription journeys

**Files:**
- Create: `web/tests/e2e/roles-workflow.e2e.ts`
- Modify: `web/tests/e2e/fixtures.ts`
- Modify: `web/tests/e2e/README.md`
- Verify: `backend/tests/api/router_test.go`
- Verify: `backend/tests/repository/tenant_rls_test.go`
- Verify: `backend/tests/repository/journal_approval_repo_test.go`
- Verify: `backend/tests/repository/audit_workflow_repo_test.go`

**Interfaces:**
- Consumes: test accounts for the supported role hierarchy and backend integration tests from the access-control plan.
- Produces: browser assertions for role labels/navigation and Product Owner/User workflows, backed by API/integration coverage for all permission combinations and tenant boundary cases.

- [ ] **Step 1: Add browser checks** for the distinct Business Owner presentation and appropriate role navigation.
- [ ] **Step 2: Verify Go route tests cover all eight roles** for explicit permission allow/deny cases, unauthenticated requests, and wrong-tenant object IDs; add missing table cases to `router_test.go`.
- [ ] **Step 3: Verify approval tests** cover submit, approve, reject, cancel, post, resubmit, self-approval, and immutable posted entries; add only missing cases.
- [ ] **Step 4: Verify subscription tests** cover active, expired, suspended, missing-plan, and renewal/payment access; add only missing cases.
- [ ] **Step 5: Run focused backend integration and browser tests** with both migration and runtime DB credentials; do not treat skipped DB tests as success.
- [ ] **Step 6: Commit the completed workflow coverage** with the required trailer.

### Task 4: Running full validation and recording remaining gaps

**Files:**
- Create: `docs/dev-docs/2026-12-15-auth-admin-mvp-validation-results.md`
- Modify: `docs/dev-docs/auth-workflow-contracts.md`
- Modify: `docs/dev-docs/spec-vs-implementation.md`

**Interfaces:**
- Consumes: completed access-control and admin-workflow plans plus a working local Compose stack.
- Produces: recorded verification results and any explicitly unresolved release gaps, without changing frozen specification documents.

- [ ] **Step 1: Start the local stack** with `docker compose --profile local-db --profile full up -d --build`.
- [ ] **Step 2: Apply migrations and seed local data** using the migration URL and the documented local setup.
- [ ] **Step 3: Run backend validation** from `backend`: `go test -count=1 ./tests/...` and `go vet ./...`; confirm RLS integration tests ran using the runtime role.
- [ ] **Step 4: Run frontend validation** from `web`: `pnpm test`, `pnpm type-check`, `pnpm lint`, `pnpm build`, and `pnpm test:e2e`.
- [ ] **Step 5: Rebuild/restart the UI** with `docker compose up -d --build web` and smoke-test `/health`, `/admin`, invite acceptance, and the workspace.
- [ ] **Step 6: Record validation results in the new report** and update active contracts with verified behavior and remaining gaps; do not edit the existing untracked project-status file or claim skipped checks passed.
- [ ] **Step 7: Commit the validation documentation** with the required trailer.
