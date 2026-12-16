# Authentication and Access Control Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce the selected RBAC matrix, valid tenant hierarchy, immediate access changes, forced password changes, and the documented browser token-storage contract.

**Architecture:** Keep authorization in backend middleware and application services. Validate token identity against current database state, centralize tenant-child and role rules, and use in-memory access tokens plus scope-specific HttpOnly refresh cookies.

**Tech Stack:** Go 1.22+, Chi, PostgreSQL/pgx, RS256 JWT, Next.js, TypeScript, Vitest.

**Spec:** [2026-12-15-auth-workflow-alignment-design.md](./2026-12-15-auth-workflow-alignment-design.md)

## Global Constraints

- Preserve the handler → service → repository layering and tenant context from authenticated middleware.
- Backend tests belong in `backend/tests/`; frontend tests belong in `web/tests/`.
- Access token lifetime remains 15 minutes; refresh tokens remain 30 days and rotate on use.
- Use the User Roles matrix: accountants cannot post; firm admins and branch admins have the matrix's stated create/post permissions.
- A submitter cannot approve their own request except firm admins and product owners.
- Follow `login.md` token storage intent: access tokens in memory, refresh tokens in HttpOnly cookies.
- Preserve separate workspace and admin sessions; never treat a caller-provided scope as authorization.
- Do not edit frozen specification documents under `docs/01.*`–`docs/06.*`.
- Commit each verified task on the scoped branch; never push directly to `main`.

## Review Focus

- A branch admin or firm admin requests an invalid parent/child combination; reject it without inserting a tenant.
- A deactivated, moved, suspended, or role-changed identity reuses an old access token; reject it immediately.
- A user with `must_change_password` calls a protected write endpoint directly; allow only the password-completion/session endpoints.
- Workspace and product-owner sessions coexist; refreshing or logging out one scope must not overwrite or revoke the other.
- A malformed/missing refresh cookie or failed rotation must clear only the matching scope and return an explicit authentication failure.

---

### Task 1: Enforce RBAC and tenant hierarchy rules

**Files:**
- Modify: `backend/internal/models/auth.go`
- Modify: `backend/internal/service/auth_service.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Test: `backend/tests/models/auth_test.go`
- Test: `backend/tests/api/handler/auth_handler_test.go`

**Interfaces:**
- Produces: `models.CanCreateChildTenant(actorRole, parentType, childType string) bool`; use it from `AuthService.CreateChildTenant`.
- Tenant hierarchy is firm → business → branch. Product-owner firm onboarding continues through the dedicated admin-firm route.

- [x] **Step 1: Write table-driven policy tests**

Add `TestCanCreateChildTenant` for firm→business, business→branch, invalid firm→branch, invalid branch→business, branch-admin management denial, and business-owner branch creation. Add `TestRolePermissionMatrix` cases for product owner, firm admin, branch admin, and accountant, including each role's journal write/approve/post permissions.

- [x] **Step 2: Run the focused tests and verify failure**

Run: `cd backend; go test ./tests/models ./tests/api/handler -run 'TestCanCreateChildTenant|TestCreateTenant' -count=1`
Expected: FAIL because the centralized policy and service enforcement are absent.

- [x] **Step 3: Implement the policy and enforce it before persistence**

Keep route permission checks as defense in depth. Validate actor capability, requested parent type, and child type in the service; do not rely on the current database type-only check.

- [x] **Step 4: Run focused and backend tests**

Run: `cd backend; go test ./tests/models ./tests/api/handler -count=1`
Expected: PASS.

- [x] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `fix(auth): enforce tenant hierarchy and role rules` message.

### Task 2: Enforce current identity and first-login password changes

**Files:**
- Modify: `backend/internal/middleware/auth.go`
- Modify: `backend/internal/middleware/rbac.go`
- Modify: `backend/internal/api/router.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Modify: `backend/cmd/server/main.go`
- Modify: `backend/internal/models/auth.go`
- Test: `backend/tests/middleware/rbac_test.go`
- Test: `backend/tests/api/router_test.go`
- Test: `backend/tests/repository/auth_identity_test.go`

**Interfaces:**
- Produces: `middleware.AccessIdentity` containing current role and `MustChangePassword`.
- Produces: `middleware.AccessIdentityVerifier.VerifyAccessIdentity(ctx, userID, tenantID, claimedRole) (AccessIdentity, error)`.
- `Authenticate` rejects inactive/moved identities, inactive ancestors, and JWTs whose role no longer matches the database.

- [x] **Step 1: Add middleware tests with a fake identity verifier**

Add `TestAuthenticateRejectsStaleIdentity` covering inactive user, role mismatch, inactive tenant ancestor, and a valid identity. Add `TestMustChangePasswordBlocksProtectedWrites` covering allowed password/profile/session routes and a denied write route. Add a repository integration test for current user/role/tenant lookup, skipped only when the test database is not configured.

- [x] **Step 2: Run the focused tests and verify failure**

Run: `cd backend; go test ./tests/middleware ./tests/api -run 'TestAuthenticateRejectsStaleIdentity|TestMustChangePasswordBlocksProtectedWrites' -count=1`
Expected: FAIL because authentication currently trusts only JWT claims.

- [x] **Step 3: Implement database-backed identity verification and route gating**

Add a repository query that verifies the current user, role, tenant, and tenant ancestors. Inject the verifier from `backend/cmd/server/main.go`. Add a password-change-required middleware after authentication, with an explicit allowlist for profile, password change, session management, and logout endpoints.

- [x] **Step 4: Run focused and backend tests**

Run: `cd backend; go test ./tests/middleware ./tests/api -count=1; go test -count=1 ./tests/...`
Expected: PASS; existing roles continue to work and stale or forced-change identities are denied as specified.

- [x] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `fix(auth): revalidate access identity and enforce password change` message.

### Task 3: Move refresh credentials to scope-specific HttpOnly cookies

**Files:**
- Modify: `backend/internal/api/handler/auth_handler.go`
- Modify: `backend/internal/api/router.go`
- Modify: `backend/internal/service/auth_service.go`
- Modify: `web/lib/api/tokens.ts`
- Modify: `web/lib/api/http.ts`
- Modify: `web/lib/api/auth.ts`
- Modify: `web/lib/api/types.ts`
- Modify: `web/components/app-dashboard.tsx`
- Modify: `web/components/admin/admin-shell.tsx`
- Modify: `web/components/admin/admin-security-panel.tsx`
- Modify: `web/features/auth/login-screen.tsx`
- Modify: `web/features/auth/workspace-session.tsx`
- Modify: `web/app/(auth)/login/page.tsx`
- Test: `backend/tests/api/handler/auth_cookie_test.go`
- Test: `web/tests/api-http.test.ts`

**Interfaces:**
- Auth responses return an access token and user/tenant data; the raw refresh token is never serialized into JSON.
- Workspace and admin refresh cookies have distinct names. Refresh and logout select a cookie using an explicit scope hint, but server authorization still comes from the token.
- Frontend access tokens are scope-specific and memory-only; refresh credentials stay in scope-specific HttpOnly cookies.

- [x] **Step 1: Add handler and frontend tests for cookie-only refresh**

Assert login/refresh set HttpOnly cookies, JSON omits `refresh_token`, scope cookies remain isolated, and API refresh sends credentials without a refresh-token request body. Assert a 401 refresh retries once and clears only the failed scope.

- [x] **Step 2: Run focused tests and verify failure**

Run: `cd backend; go test ./tests/api/handler -run 'Test(Login|Refresh|Logout).*Cookie' -count=1`
Run: `cd web; pnpm test -- api-http.test.ts`
Expected: FAIL against the current JSON/localStorage token flow.

- [x] **Step 3: Implement the cookie and in-memory token contract**

Use secure cookie attributes in production and a development-compatible Secure setting. Restore sessions by refreshing the scope-specific cookie after page load. Do not retain tokens in local or session storage.

- [x] **Step 4: Run focused tests and frontend checks**

Run: `cd backend; go test ./tests/api/handler -count=1`
Run: `cd web; pnpm test -- api-http.test.ts; pnpm type-check`
Expected: PASS; workspace and admin sessions remain independent.

- [x] **Step 5: Commit the verified task**

Stage only the files listed above and commit with a conventional `fix(auth): use scoped HttpOnly refresh cookies` message.
