# Subscription and Frontend Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce documented subscription feature entitlements, keep access state fresh after billing changes, and present read-only/authorization failures accurately in the frontend.

**Architecture:** Store feature entitlements with subscription plans, check entitlements and subscription state server-side, invalidate the existing short-lived cache after billing mutations, and expose typed API errors/state to the UI.

**Tech Stack:** Go 1.22+, PostgreSQL/Goose, Chi, Next.js, TypeScript, TanStack Query, Vitest.

**Spec:** [2026-12-15-auth-workflow-alignment-design.md](./2026-12-15-auth-workflow-alignment-design.md)

## Global Constraints

- Expired, past-due, cancelled, suspended, and unassigned tenants are read-only; renewal and payment-review paths remain accessible.
- Plan entitlements follow the documented feature matrix; `standard` uses the Starter entitlement set.
- Feature access is enforced by the backend, not only hidden in the frontend.
- Keep tenant resolution and authorization rooted in authenticated context; never trust a request tenant ID without descendant validation.
- Use existing React Query/API modules and surface failures explicitly rather than returning success-shaped empty data.
- Frontend tests belong in `web/tests/`; backend tests belong in `backend/tests/`.
- Goose migrations include Up and Down sections.
- Do not edit frozen specification documents under `docs/01.*`–`docs/06.*`; update `docs/dev-docs/`.
- After any UI change in `web/`, rebuild/restart with `docker compose up -d --build web`.
- Commit each verified task on the scoped branch; never push directly to `main`.

## Review Focus

- Starter or standard tenant attempts an approval workflow; deny the feature even while the subscription is active.
- A plan is missing or inactive; do not grant an entitlement by default.
- A tenant renews or is suspended while a cached write decision exists; reflect the change without waiting for a stale cache entry.
- An expired tenant loads data and attempts a write; show read-only state and preserve the API’s 402 status.
- A workspace token expires while loading audit data; refresh using workspace credentials and show request failures instead of an empty audit trail.

---

### Task 1: Persist and evaluate plan entitlements

**Files:**
- Create: `backend/internal/database/migrations/017_subscription_entitlements.sql`
- Modify: `backend/internal/models/subscription.go`
- Modify: `backend/internal/repository/subscription_repo.go`
- Modify: `backend/internal/service/subscription_service.go`
- Test: `backend/tests/models/workflow_subscription_test.go`
- Test: `backend/tests/service/subscription_service_test.go`

**Interfaces:**
- Produces: `SubscriptionPlan.Features map[string]bool` and a service check `HasFeature(ctx, tenantID, feature) (bool, error)`.
- Seed `approval_workflow` as disabled for `starter` and `standard`, enabled for `professional`, `business`, and `enterprise`.
- Unknown or inactive plan IDs fail closed for feature access.

- [ ] **Step 1: Add failing entitlement model/service tests**

Add tests for the specified plan matrix, unknown plans, inactive plans, missing subscriptions, and tenant-descendant resolution.

- [ ] **Step 2: Run focused tests and verify failure**

Run: `cd backend; go test ./tests/models ./tests/service -run 'Test.*Entitlement|Test.*Feature' -count=1`
Expected: FAIL because plans currently contain no feature data or checks.

- [ ] **Step 3: Add the migration and entitlement lookup**

Add a JSONB feature map with a safe empty default, seed the specified initial values idempotently, load it with the effective subscription plan, and expose the service check. Do not implement transaction/storage quotas in this task.

- [ ] **Step 4: Run focused and backend tests**

Run: `cd backend; go test ./tests/models ./tests/middleware -count=1; go test -count=1 ./tests/...`
Expected: PASS; unknown feature/plan combinations are denied.

- [ ] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `feat(subscriptions): add plan feature entitlements` message.

### Task 2: Enforce feature gates and invalidate subscription cache

**Files:**
- Modify: `backend/internal/middleware/subscription.go`
- Modify: `backend/internal/middleware/subscription_cache.go`
- Modify: `backend/internal/api/router.go`
- Modify: `backend/internal/service/subscription_service.go`
- Modify: `backend/cmd/server/main.go`
- Test: `backend/tests/middleware/subscription_test.go`
- Test: `backend/tests/middleware/scalability_test.go`
- Test: `backend/tests/api/router_test.go`
- Test: `backend/tests/service/subscription_service_test.go`

**Interfaces:**
- Produces: a `RequireSubscriptionFeature(checker, feature)` middleware that returns 403 when a plan lacks a feature.
- Produces: a service-level `SubscriptionCacheInvalidator` interface wired to the existing cached checker.
- Invalidate cached write decisions after plan assignment, verified payment/renewal, or status change, including descendants that inherit the changed subscription.

- [ ] **Step 1: Add failing feature-gate and cache tests**

Assert Starter approval requests return 403, eligible plans pass, expired subscriptions still return 402 for writes, renewal clears cached denial, and suspension clears cached allowance.

- [ ] **Step 2: Run focused tests and verify failure**

Run: `cd backend; go test ./tests/middleware ./tests/api ./tests/service -run 'Test.*Subscription.*(Feature|Cache|Expired)' -count=1`
Expected: FAIL because approval routes lack feature checks and billing actions do not invalidate the cache.

- [ ] **Step 3: Implement middleware and cache invalidation**

Apply the feature gate to approval routes. Keep payment/renewal routes outside the read-only middleware. Invalidate cached write decisions after billing state changes, including inherited descendant decisions.

- [ ] **Step 4: Run focused and backend tests**

Run: `cd backend; go test ./tests/middleware ./tests/api -count=1; go test -count=1 ./tests/...`
Expected: PASS; plan feature and subscription status checks are independent and both enforced.

- [ ] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `fix(subscriptions): enforce entitlements and refresh access cache` message.

### Task 3: Surface API errors and subscription read-only state

**Files:**
- Modify: `web/lib/api/http.ts`
- Modify: `web/lib/api/admin.ts`
- Modify: `web/lib/api/workspace.ts`
- Modify: `web/lib/api/types.ts`
- Modify: `web/components/app-dashboard.tsx`
- Modify: `web/app/(dashboard)/approvals/page.tsx`
- Modify: `web/hooks/use-workspace-queries.ts`
- Modify: `web/components/admin/admin-shell.tsx`
- Modify: `web/components/admin/admin-subscriptions-panel.tsx`
- Create: `web/lib/subscription-access.ts`
- Test: `web/tests/api-http.test.ts`
- Test: `web/tests/subscription-access.test.ts`

**Interfaces:**
- Produces: `ApiError extends Error` with `status` and parsed API error details.
- Workspace audit calls use workspace scope; admin audit calls use admin scope.
- Workspace subscription state and 402 responses show read-only/feature-unavailable feedback and disable affected live mutations.

- [ ] **Step 1: Add failing API and read-only state tests**

Assert `apiFetch` preserves status for 401/402/403, retries a 401 once with the correct scope, and audit requests use workspace/admin scopes correctly. Add `TestWorkspaceAccessState` for missing, readable, expired/read-only, and feature-denied states; confirm read-only disables writes and feature denial remains distinct from read-only mode.

- [ ] **Step 2: Run frontend tests and verify failure**

Run: `cd web; pnpm test -- api-http.test.ts subscription-access.test.ts`
Expected: FAIL because errors currently lose structured status and the workspace audit call uses admin scope.

- [ ] **Step 3: Implement structured errors and visible read-only behavior**

Remove empty-array fallbacks for failed in-scope requests. Display workspace read-only state and actionable 402/403 feedback, and disable approval actions when the subscription or feature is unavailable. Keep state derivation in a small pure helper so it can be tested using the existing Vitest setup.

- [ ] **Step 4: Run frontend validation and rebuild**

Run: `cd web; pnpm test; pnpm type-check; pnpm lint; pnpm build`
Then run: `docker compose up -d --build web`
Expected: all checks pass and the web container serves the updated UI.

- [ ] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `fix(web): surface subscription and authorization states` message.

### Task 4: Align active development contracts

**Files:**
- Modify: `docs/dev-docs/spec-vs-implementation.md`
- Modify: `docs/dev-docs/frontend-api-integration.md`
- Modify: `docs/dev-docs/four-tier-role-hierarchy.md`
- Create: `docs/dev-docs/auth-workflow-contracts.md`

**Interfaces:**
- The new development contract records the approved role matrix, self-approval exception, cookie/access-token handling, approval source of truth, audit reliability, and subscription entitlement/read-only behavior.
- Frozen original specifications remain unchanged.

- [ ] **Step 1: Review the implementation and list stale development-contract statements**

Compare the completed API/UI behavior against the three development documents; record only statements contradicted by verified behavior.

- [ ] **Step 2: Update the development contracts**

Document the selected policy and current API behavior. Keep the spec-vs-implementation log focused on intentional deviations; do not claim a workflow is live until its API/UI tests pass.

- [ ] **Step 3: Verify documentation links and scope**

Run a targeted `rg` over `docs/dev-docs` for the old conflicting token, role, approval, and 402 descriptions. Expected: no active contradictory guidance remains in the updated development contracts.

- [ ] **Step 4: Commit the verified task**

Stage only the files listed above and commit with a conventional `docs: align auth and subscription workflow contracts` message.
