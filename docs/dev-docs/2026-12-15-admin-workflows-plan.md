# Product Owner Admin Workflows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete Product Owner Business/Branch management and end-to-end user invitations across the existing admin and workspace interfaces.

**Architecture:** Reuse the tenant and user services, scoped transactions, and route permissions from the access-control plan. Add a hashed, single-use invitation lifecycle, and expose supported hierarchy and user operations through React Query-backed screens.

**Tech Stack:** Go 1.22+, Chi, PostgreSQL 15+, pgx, Goose, Next.js 16.5.1, TypeScript, React Query, Zod, Vitest.

**Spec:** [Authentication and Admin MVP Completion Design](./2026-12-15-auth-admin-mvp-design.md)

## Global Constraints

- Implement tenant/user operations as `handler → service → repository → models`.
- Derive tenant identity from authenticated context; never trust a client-provided `tenant_id` as authorization.
- Preserve strict role-rank checks, Firm → Business → Branch creation rules, and the statuses `active`, `inactive`, and `suspended`.
- Store only invitation-token hashes; raw links are returned only on creation/resend and never written to logs or audit metadata.
- Invitation links are single-use, expire after seven days, can be revoked/replaced, and require the invitee to set a password before activation.
- Keep frontend tests in `web/tests/` and use the existing React Query, Zod, and shared UI patterns.
- Do not add an email provider or change journal-approval and subscription policy.

## Review Focus

1. A manager creates an invitation for a same-rank or higher role; the API rejects it using the existing rank rules.
2. An invitation targets a tenant outside the actor's hierarchy; the API rejects it regardless of any UI tenant selector.
3. An invite is expired, revoked, or accepted twice; only the first valid acceptance creates an active user.
4. An invite token appears in logs, audit metadata, persistent browser storage, or a later list response; only the creation/resend response exposes it.
5. A tenant create/edit/status or user mutation succeeds while its audit write fails; the mutation rolls back and the UI reports the failure.

---

### Task 1: Correct Business Owner role presentation

**Files:**
- Modify: `web/features/workspace/dashboard-config.ts`
- Test: `web/tests/roles.test.ts`
- Modify: `web/components/admin/admin-types.ts`

**Interfaces:**
- Consumes: the backend role code `business_owner` and existing `ROLE_LABELS`.
- Produces: a distinct “Business Owner” label and Business Owner navigation/actions that match the existing `business_owner` permissions.

- [ ] **Step 1: Add failing role-mapping tests** for all eight backend role codes, especially the distinct `business_owner` label and scope.
- [ ] **Step 2: Run `pnpm test -- roles.test.ts`** and confirm the Business Owner expectation fails.
- [ ] **Step 3: Update the role mapping and role-specific navigation** without changing backend role permissions or promoting the user to Firm scope.
- [ ] **Step 4: Run `pnpm test -- roles.test.ts validation.test.ts` and `pnpm type-check`.**
- [ ] **Step 5: Commit the corrected role presentation** with a conventional commit and the required Copilot co-author trailer.

### Task 2: Completing hierarchy management in the backoffice

**Files:**
- Modify: `web/lib/api/admin.ts`
- Modify: `web/hooks/use-admin-queries.ts`
- Modify: `web/components/admin/admin-firms-panel.tsx`
- Modify: `web/components/admin/tenant-inspector-panel.tsx`
- Modify: `web/lib/validation/schemas.ts`
- Test: `web/tests/api-http.test.ts`
- Verify existing: `backend/internal/api/handler/auth_handler.go` and `backend/internal/service/auth_service.go`

**Interfaces:**
- Consumes: authenticated admin scope, existing `POST /api/v1/tenants`, `PATCH /api/v1/tenants/{id}`, `PATCH /api/v1/tenants/{id}/status`, and the protected API from the access-control plan.
- Produces: admin API methods and query invalidation for creating/editing Business and Branch nodes and changing supported node status.

- [ ] **Step 1: Add API-client tests** for admin-scope headers, request bodies, URL encoding, and error propagation for the existing tenant endpoints.
- [ ] **Step 2: Run `pnpm test -- api-http.test.ts`** and verify the new client expectations fail.
- [ ] **Step 3: Add typed tenant create/update methods and React Query mutations** in the existing admin API and query modules; invalidate the inspected tenant and firm list after changes.
- [ ] **Step 4: Add Business/Branch create/edit/status controls** to the existing hierarchy inspector, constraining choices to the selected node's allowed child type and preserving existing `CustomSelect` and shared UI primitives.
- [ ] **Step 5: Run `pnpm test -- api-http.test.ts`, `pnpm type-check`, and `pnpm lint`.**
- [ ] **Step 6: Commit the verified hierarchy workflow** with the required trailer.

### Task 3: Adding the invitation API and storage lifecycle

**Files:**
- Create: `backend/internal/models/invitation.go`
- Create: `backend/internal/repository/invitation_repo.go`
- Create: `backend/internal/service/invitation_service.go`
- Create: `backend/internal/api/handler/invitation_handler.go`
- Modify: `backend/internal/api/router.go`
- Modify: `backend/cmd/server/main.go`
- Create: `backend/internal/database/migrations/021_user_invitations.sql`
- Test: `backend/tests/models/invitation_test.go`
- Test: `backend/tests/repository/invitation_repo_test.go`
- Test: `backend/tests/service/invitation_service_test.go`
- Test: `backend/tests/api/handler/invitation_handler_test.go`
- Test: `backend/tests/api/router_test.go`

**Interfaces:**
- Consumes: `WithTenantTx`, `WithTenantHierarchyTx`, and audit transaction behavior from the access-control plan; existing `models.CanManageRole`.
- Produces:
  - `POST /api/v1/invitations` and `GET /api/v1/invitations`, protected by `users:manage` and the existing tenant/subscription rules.
  - `POST /api/v1/invitations/{id}/resend` and `DELETE /api/v1/invitations/{id}`, scoped to the actor's tenant hierarchy.
  - Rate-limited public `POST /api/v1/auth/invitations/accept`, accepting `{token, password}`.
  - Creation/resend responses that include a one-time invitation link; list responses never include its token.

- [ ] **Step 1: Add model tests** for pending, accepted, expired, and revoked invitation states and seven-day validity.
- [ ] **Step 2: Add repository tests** proving only a matching, unexpired, unused token is consumed and the invitee/user/audit commit atomically.
- [ ] **Step 3: Add service tests** for role-rank rejection, out-of-hierarchy rejection, duplicate pending email, single-use acceptance, and revoke/resend behavior.
- [ ] **Step 4: Run the focused backend tests** and verify invalid or replayed cases fail before implementation.
- [ ] **Step 5: Add migration `021_user_invitations.sql`** with a tenant-scoped invitation table, hashed token, expiry/acceptance/revocation fields, indexes, RLS policy, and Goose Up/Down markers; wrap any PL/pgSQL block with StatementBegin/StatementEnd.
- [ ] **Step 6: Implement repository/service/handler methods** with cryptographically random tokens, password-strength validation, strict hierarchy/role checks, rate limiting, and transactionally audited state changes.
- [ ] **Step 7: Wire routes and dependencies**; return the raw invite link only on create/resend, and use a seven-day expiry.
- [ ] **Step 8: Run `go test ./tests/models ./tests/repository ./tests/service ./tests/api/handler ./tests/api -run 'Test.*(Invitation|Invite)' -count=1`.**
- [ ] **Step 9: Commit the backend invitation lifecycle** with the required trailer.

### Task 4: Connecting invitations to admin and workspace user management

**Files:**
- Create: `web/app/(auth)/accept-invitation/page.tsx`
- Create: `web/components/admin/create-invitation-drawer.tsx`
- Modify: `web/components/admin/admin-users-panel.tsx`
- Modify: `web/components/workspace/firm-users-panel.tsx`
- Modify: `web/components/app-dashboard.tsx`
- Modify: `web/lib/api/admin.ts`
- Modify: `web/lib/api/workspace.ts`
- Modify: `web/hooks/use-admin-queries.ts`
- Modify: `web/hooks/use-workspace-queries.ts`
- Modify: `web/lib/validation/schemas.ts`
- Test: `web/tests/api-http.test.ts`
- Test: `web/tests/validation.test.ts`

**Interfaces:**
- Consumes: the invitation routes and request/response types from Task 3.
- Produces: invitation list/create/resend/revoke actions for authorized administrators and a public password-setup page that accepts the token from the URL fragment.

- [ ] **Step 1: Add schema tests** for invitation email/role/tenant fields and strong password confirmation on acceptance.
- [ ] **Step 2: Add API tests** for admin/workspace auth scopes, token acceptance payload, and error propagation; ensure token data is not persisted to browser storage.
- [ ] **Step 3: Implement typed API methods and query hooks** with invalidation after create, revoke, resend, and accept.
- [ ] **Step 4: Add invitation management to both user-management surfaces**; render pending/expired/accepted states, make the raw link copyable only immediately after create/resend, and show server errors instead of success-shaped results.
- [ ] **Step 5: Implement `/accept-invitation`** to read the token from the fragment, submit it with the invitee's password, clear it from the URL, and show distinct invalid/expired/revoked/accepted outcomes.
- [ ] **Step 6: Replace the preview-only invite action** with navigation to the real Product Owner or workspace user-management surface; do not append preview rows for invitations.
- [ ] **Step 7: Run `pnpm test -- api-http.test.ts validation.test.ts`, `pnpm type-check`, `pnpm lint`, and `pnpm build`.**
- [ ] **Step 8: Commit the verified invitation UI** with the required trailer.

### Task 5: Surfacing admin data and audit failures

**Files:**
- Create: `backend/internal/repository/system_admin_repo.go`
- Create: `backend/internal/service/system_admin_service.go`
- Modify: `backend/internal/api/handler/system_admin_handler.go`
- Modify: `backend/internal/api/handler/tenant_inspect_handler.go`
- Modify: `backend/cmd/server/main.go`
- Test: `backend/tests/service/system_admin_service_test.go`
- Test: `backend/tests/api/handler/system_admin_handler_test.go`
- Test: `backend/tests/api/handler/tenant_inspect_handler_test.go`
- Modify: `web/components/admin/admin-overview-panel.tsx`
- Modify: `web/components/admin/admin-security-panel.tsx`
- Modify: `web/components/admin/admin-settings-panel.tsx`

**Interfaces:**
- Consumes: `WithPlatformTx` from the access-control plan and explicit repository errors.
- Produces: admin health/security/settings/tenant inspection results that return visible errors instead of empty success-shaped data; settings and tenant status changes are atomic with critical audit writes.

- [ ] **Step 1: Add tests** for failed health/security/tenant-inspection queries and audit-write failures on settings/status mutations.
- [ ] **Step 2: Run the focused backend tests** and confirm current suppressed-error paths fail the expectations.
- [ ] **Step 3: Move admin queries into repository/service methods** using `WithPlatformTx`; propagate query, scan, and audit errors to handlers.
- [ ] **Step 4: Make platform settings and tenant-status mutations atomic with their audit records**; do not report success when the audit insert fails.
- [ ] **Step 5: Update admin screens** to show loading, empty, degraded, and error states distinctly; do not substitute empty KPI values after API failure.
- [ ] **Step 6: Run focused backend tests plus `pnpm type-check` and `pnpm test`.**
- [ ] **Step 7: Commit the verified admin reliability changes** with the required trailer.

## UI validation

- After any frontend change, run `docker compose up -d --build web` and confirm `http://localhost:3000/admin` responds successfully.
