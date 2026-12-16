# RBAC & Hierarchy Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all verified High, Medium, and Low RBAC, organizational hierarchy, tenant-isolation, session, approval, and documentation findings (`RBAC-01`–`RBAC-15` and `NEW-01`–`NEW-11`) on a clean branch off `develop`.

**Architecture:** Harden authentication, MFA, password-reset, and invitation lifecycles in `auth_service.go` / `auth_repo.go`; enforce full ancestor-chain active checks and subtree token revocation on tenant suspension; tighten PostgreSQL RLS policies via a new SQL migration (`022_rbac_rls_and_receipt_ownership.sql`) while updating admin/inspector queries for strict RLS compatibility; store immutable receipt ownership on upload; enforce creator + submitter separation-of-duties on journal approvals; and align frontend UI actions and RBAC documentation with backend policy.

**Tech Stack:** Go (`chi`, `pgx/v5`), PostgreSQL (RLS migrations), Next.js / TypeScript (`web/`), `go test`, `npm test`.

**Spec:** Audit findings `RBAC-01`–`RBAC-15` and `NEW-01`–`NEW-11` verified against `Book-Keeper-Workspace` on 2026-12-16.

## Global Constraints

- Base branch: create a new branch off `develop` (e.g., `fix/rbac-hierarchy-hardening-2` since `fix/security-rbac-hardening` already exists) using `create-branch` conventions; push to `origin` for merge into `develop`.
- All SQL schema/RLS changes must be additive migrations in `backend/internal/database/migrations/` (starting at `022_`).
- Every backend fix must include a focused Go unit/repository/handler test (`go test ./...`) that fails before the fix and passes after.
- Frontend changes must pass `npm test` and typecheck/lint in `web/`.
- Scope excludes `RBAC-16` (replacing browser-preview accounting workflows with full ledger APIs), which is tracked separately.

## Review Focus

- **Parent Firm suspended while child Business/Branch stays `active`**: Login, Refresh, ResetPassword, CreateChildTenant, UpdateTenant, UpdateTenantStatus, UpdateUserStatus, and TenantResetUserPassword must all reject operations for descendants of a suspended ancestor.
- **Strict non-superuser DB role with `FORCE ROW LEVEL SECURITY`**: `GetSecurityAlerts` and `InspectTenant` must not silently return `0`/`[]` or fail when `app.tenant_id` is unset; they must run under explicit `app.identity_access = 'on'` (or tenant-scoped transactions).
- **Cross-tenant receipt filename knowledge**: Submitting a payment in Tenant B with Tenant A's `receipt_url` must be rejected and must never transfer receipt download ownership.
- **Resubmitted & third-party-submitted journals**: A user who created OR last submitted a journal must be blocked from approving it, and an `accountant` must not be able to cancel an already-`approved` journal.
- **MFA takeover via `/mfa/setup` or `/mfa/disable`**: Neither endpoint may weaken or replace an already-enabled MFA configuration without verifying both `current_password` and a valid current TOTP code.

---

### Task 1: Branch Setup & Baseline Verification

**Files:**
- None (git branch creation + baseline test run)

**Interfaces:**
- Produces: Clean branch `fix/rbac-hierarchy-hardening` created from `develop`.

- [ ] **Step 1: Create branch from `develop`**

Run:
```powershell
git fetch origin develop
git checkout -b fix/rbac-hierarchy-hardening origin/develop
```
Expected: Switched to a new branch `fix/rbac-hierarchy-hardening` at `origin/develop`.

- [ ] **Step 2: Run baseline tests**

Run:
```powershell
cd backend; go test ./internal/... ./tests/...
cd ../web; npm test
```
Expected: Baseline suite runs and reports current pass/skip status.

---

### Task 2: MFA Re-Authentication & Disable Hardening (`RBAC-01`, `NEW-05`)

**Files:**
- Modify: `backend/internal/api/handler/auth_handler.go`
- Modify: `backend/internal/service/auth_service.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Test: `backend/tests/api/handler/mfa_hardening_test.go`

**Interfaces:**
- Modifies: `AuthService.SetupMFA(ctx, userID, currentPassword, currentCode string) (*MFASetupResponse, error)`
- Modifies: `AuthService.DisableMFA(ctx, userID, currentPassword, currentCode string) error`

- [ ] **Step 1: Write failing tests for MFA setup replacement and MFA disable**
  - Test `SetupMFA` when `user.MFAEnabled == true` without `current_password` or valid `current_code` → returns `401`/`403` error and leaves `mfa_enabled = true` and `mfa_secret` unchanged.
  - Test `SetupMFA` when `user.MFAEnabled == false` → succeeds without `current_code`.
  - Test `DisableMFA` without valid `current_code` → fails; with valid `current_password` + `current_code` → disables MFA and revokes all active refresh tokens for `userID`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `go test ./tests/api/handler -run TestMFAHardening -v`
  - Expected: FAIL.

- [ ] **Step 3: Implement MFA re-auth checks and session revocation**
  - In `auth_handler.go`: decode optional `current_password` and `code` in `SetupMFA`; require `current_password` and `code` in `DisableMFA`.
  - In `auth_service.go`: in `SetupMFA`, if `user.MFAEnabled`, verify `currentPassword` and validate TOTP `currentCode` against `user.MFASecret` before generating/saving a new secret. In `DisableMFA`, verify both `currentPassword` and TOTP `currentCode`, disable MFA, and call `RevokeAllUserRefreshTokens`.

- [ ] **Step 4: Run test to verify it passes & commit**
  - Run: `go test ./tests/api/handler -run TestMFAHardening -v`
  - Commit: `fix(auth): require reauthentication for MFA replacement and disable`

---

### Task 3: Ancestor Validation & Subtree Token Revocation (`RBAC-08`, `RBAC-10`, `NEW-01`, `NEW-02`, `NEW-03`)

**Files:**
- Modify: `backend/internal/service/auth_service.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Test: `backend/tests/repository/hierarchy_suspension_test.go`

**Interfaces:**
- Produces: `AuthRepository.RevokeSubtreeTokens(ctx, tenantID uuid.UUID) error` (revokes `refresh_tokens` and marks `password_reset_tokens` used for all users in `tenantID` and its descendants).
- Modifies: `AuthService.Refresh`, `AuthService.ResetPassword`, `AuthService.CreateChildTenant`, `AuthService.UpdateTenant`, `AuthService.UpdateTenantStatus`, `AuthService.UpdateUserStatus`, `AuthService.TenantResetUserPassword`.

- [ ] **Step 1: Write failing tests for ancestor suspension enforcement**
  - Test suspended Firm with `active` Business and `active` Branch:
    - Branch user `Refresh` → rejected (`ErrTenantInactive`); locked user `Refresh` → rejected (`ErrAccountLocked`).
    - Branch user `ResetPassword` with pre-existing valid token → rejected (`ErrTenantInactive`).
    - Business Owner `CreateChildTenant`, `UpdateTenant`, `UpdateTenantStatus`, `UpdateUserStatus`, `TenantResetUserPassword` → rejected (`ErrTenantInactive`).
    - Calling `UpdateTenantStatus(firmID, "suspended")` revokes active `refresh_tokens` and `password_reset_tokens` of descendant branch users.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `go test ./tests/repository -run TestHierarchySuspension -v`
  - Expected: FAIL.

- [ ] **Step 3: Implement ancestor validation and subtree token revocation**
  - Add `RevokeSubtreeTokens` in `auth_repo.go` using recursive CTE over `tenants` to revoke `refresh_tokens` and `password_reset_tokens`.
  - Call `validateAssignment` (and `LockedUntil` check in `Refresh`) across `Refresh`, `ResetPassword`, `CreateChildTenant`, `UpdateTenant`, `UpdateTenantStatus` (when actor is not `product_owner` reactivating a root firm), `UpdateUserStatus`, and `TenantResetUserPassword`.
  - In `UpdateTenantStatus`, call `RevokeSubtreeTokens` whenever new status != `"active"`.

- [ ] **Step 4: Run test to verify it passes & commit**
  - Run: `go test ./tests/repository -run TestHierarchySuspension -v`
  - Commit: `fix(auth): enforce full ancestor validation and revoke descendant tokens on suspension`

---

### Task 4: Password Reset Token Invalidation, Invitation Cancellation & Rate Limiting (`RBAC-02`, `RBAC-03`, `NEW-06`, `NEW-09`)

**Files:**
- Modify: `backend/internal/api/router.go`
- Modify: `backend/internal/api/handler/auth_handler.go`
- Modify: `backend/internal/service/auth_service.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Test: `backend/tests/repository/credential_lifecycle_test.go`

**Interfaces:**
- Produces: `DELETE /api/v1/users/{id}/invite` (`AuthHandler.CancelInvitation` → `AuthService.CancelInvitation(ctx, ac, targetUserID)` → `AuthRepository.CancelPendingUserInvitation(ctx, tenantID, userID)`).

- [ ] **Step 1: Write failing tests**
  - Test `ChangePassword`, `ResetPassword`, `AdminResetUserPassword`, and `TenantResetUserPassword` all mark all prior unused `password_reset_tokens` for that user as `used_at = NOW()`.
  - Test `CancelInvitation` cancels a `pending` user within the manager's hierarchy and invalidates their invite/reset tokens; rejects non-pending users and out-of-scope users.
  - Test `Login` does not return `ErrTenantInactive`/`ErrUserInactive`/`ErrAccountLocked` when the password is wrong (returns generic `ErrInvalidCredentials`).
  - Test `authRateLimit` middleware is attached to `/api/v1/auth/refresh` and `/api/v1/auth/logout`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `go test ./tests/repository -run TestCredentialLifecycle -v`
  - Expected: FAIL.

- [ ] **Step 3: Implement token invalidation, invite cancellation, rate limit, and login enumeration fix**
  - In `auth_repo.go`: update `UpdatePasswordHashAndRevokeTokens` and `AdminResetPassword` to also `UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`. Add `CancelPendingUserInvitation`.
  - In `auth_service.go` & `auth_handler.go` & `router.go`: wire `DELETE /api/v1/users/{id}/invite` with `PermUsersManage`; verify password before returning account/tenant status errors in `Login`; apply `authRateLimit` to `/refresh` and `/logout`.

- [ ] **Step 4: Run test to verify it passes & commit**
  - Run: `go test ./tests/repository -run TestCredentialLifecycle -v`
  - Commit: `fix(auth): invalidate reset tokens, add invite cancellation, and harden login/refresh`

---

### Task 5: Database RLS Hardening & Admin Query Compatibility (`RBAC-04`, `RBAC-11`, `NEW-10`)

**Files:**
- Create: `backend/internal/database/migrations/022_rls_hardening.sql`
- Modify: `backend/internal/api/handler/system_admin_handler.go`
- Modify: `backend/internal/api/handler/tenant_inspect_handler.go`
- Test: `backend/tests/repository/rls_hardening_test.go`

**Interfaces:**
- Produces: Migration `022_rls_hardening.sql` tightening RLS on `refresh_tokens`, `password_reset_tokens`, `subscriptions`, `subscription_payments`, `approval_requests`, `audit_logs`, `accounts`, `journal_entries`, `invoices` (allowing `app.identity_access = 'on'` for authorized system/inspector transactions, removing `IS NULL OR = ''` fail-open bypasses, and adding `FORCE ROW LEVEL SECURITY`).

- [ ] **Step 1: Write failing test verifying no fail-open access when `app.tenant_id` and `app.identity_access` are unset, and verifying `InspectTenant` + `GetSecurityAlerts` return real counts under `BeginIdentityTx`**
  - Run: `go test ./tests/repository -run TestRLSHardening -v`
  - Expected: FAIL.

- [ ] **Step 2: Create `022_rls_hardening.sql` and update `system_admin_handler.go` + `tenant_inspect_handler.go`**
  - Update `GetSecurityAlerts` to execute `audit_logs` queries inside `BeginIdentityTx` and handle/log errors instead of silently discarding them.
  - Ensure `022_rls_hardening.sql` adds `current_setting('app.identity_access', true) = 'on'` to read policies needed by `TenantInspectHandler` (`accounts`, `journal_entries`, `invoices`) while removing all `IS NULL OR = ''` bypasses and enabling `FORCE ROW LEVEL SECURITY`.

- [ ] **Step 3: Run tests & commit**
  - Run: `go test ./tests/repository -run TestRLSHardening -v`
  - Commit: `fix(db): remove fail-open RLS bypasses and align admin/inspector queries`

---

### Task 6: Immutable Receipt Ownership & Destination Subscription Check (`RBAC-05`, `RBAC-09`)

**Files:**
- Create: `backend/internal/database/migrations/023_receipt_ownership.sql`
- Modify: `backend/internal/api/handler/subscription_handler.go`
- Modify: `backend/internal/service/subscription_service.go`
- Modify: `backend/internal/repository/subscription_repo.go`
- Modify: `backend/internal/service/auth_service.go`
- Test: `backend/tests/repository/subscription_ownership_test.go`

**Interfaces:**
- Produces: `subscription_receipts(filename TEXT PRIMARY KEY, tenant_id UUID NOT NULL, uploaded_by UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` with RLS.
- Modifies: `UploadReceipt` records ownership row; `CanAccessReceipt` checks `subscription_receipts.tenant_id`; `RecordPayment` verifies `receipt_url` (if local) belongs to the payment's tenant.
- Modifies: `CreateUser` and `TenantReassignUserBranch` check `IsWriteAllowed(ctx, destTenantID)` on the destination tenant.

- [ ] **Step 1: Write failing tests for receipt hijacking prevention and destination-tenant subscription check**
  - Test Tenant B submitting a payment with Tenant A's receipt filename → rejected; Tenant B `CanAccessReceipt` → `false`; Tenant A `CanAccessReceipt` → `true`.
  - Test Firm Admin creating/reassigning a user into an expired Branch → rejected with subscription-expired error.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `go test ./tests/repository -run TestSubscriptionOwnership -v`
  - Expected: FAIL.

- [ ] **Step 3: Implement `023_receipt_ownership.sql`, immutable receipt checks, and destination subscription check**

- [ ] **Step 4: Run test to verify it passes & commit**
  - Run: `go test ./tests/repository -run TestSubscriptionOwnership -v`
  - Commit: `fix(subscriptions): enforce immutable receipt ownership and destination tenant entitlements`

---

### Task 7: Approval Separation-of-Duties & Audit CSV Sanitization (`RBAC-06`, `NEW-04`, `NEW-07`, `NEW-08`)

**Files:**
- Modify: `backend/internal/repository/approval_repo.go`
- Modify: `backend/internal/service/approval_service.go`
- Modify: `backend/internal/api/handler/audit_handler.go`
- Test: `backend/tests/repository/approval_sod_test.go`

**Interfaces:**
- Modifies: `transitionJournalApprovalTx` sets `submitted_by = $actorID` on `rejected -> pending_approval`.
- Modifies: `ApprovalService.ApproveJournal` blocks when `actorID == current.SubmittedBy || actorID == journal.CreatedBy` (unless `firm_admin`/`product_owner`).
- Modifies: `ApprovalService.CancelJournal` requires `PermJournalApprove` or `PermJournalPost` when current state is `approved`.
- Modifies: `AuditHandler.List` wraps all CSV fields in `auditCSVCell`.

- [ ] **Step 1: Write failing tests for resubmission `submitted_by`, creator self-approval block, approved-journal cancel restriction, and tenant CSV sanitization**
  - Run: `go test ./tests/repository -run TestApprovalSoD -v`
  - Expected: FAIL.

- [ ] **Step 2: Implement fixes in `approval_repo.go`, `approval_service.go`, and `audit_handler.go`**

- [ ] **Step 3: Run tests & commit**
  - Run: `go test ./tests/repository -run TestApprovalSoD -v`
  - Commit: `fix(approvals): enforce creator/submitter SoD, approved cancel guard, and audit CSV sanitization`

---

### Task 8: Pagination, Frontend Permission Parity & RBAC Docs (`RBAC-12`, `RBAC-13`, `RBAC-14`, `RBAC-15`, `NEW-11`)

**Files:**
- Modify: `backend/internal/repository/auth_repo.go` (support `limit`/`offset` pagination on `ListAllPlatformUsers` and `ListDescendantUsers`)
- Modify: `web/app/(dashboard)/approvals/page.tsx` (align self-reject button with backend policy)
- Modify: `web/features/workspace/dashboard-config.ts` (show `"Post"` only to roles with `PermJournalPost`)
- Modify: `docs/02.Workflows-and-Design/User-Roles-and-Permissions.md` (add `Business Owner`, resolve Branch Admin deactivation and self-approval contradictions)
- Test: `web/tests/business-owner.test.ts`

- [ ] **Step 1: Implement pagination parameters (defaulting cleanly to backward-compatible limit), UI parity fixes, and doc updates**

- [ ] **Step 2: Run full backend & frontend test suites**
  - Run: `cd backend; go test ./...`
  - Run: `cd web; npm test`
  - Expected: All tests pass.

- [ ] **Step 3: Commit**
  - Commit: `fix(rbac): align UI permission parity, user list pagination, and RBAC documentation`
