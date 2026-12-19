# Security, Auth, Audit Logs & Scalability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remediate all Critical, High, and prioritized Medium security, authentication, audit-log, and scalability findings from the BookKeeper audit across the Go backend, PostgreSQL schema, Next.js frontend, and container deployment.

**Architecture:** We deliver the hardening in three progressive layers: (1) immediate tenant-isolation, HTTP/upload security, and MFA login fixes; (2) auth/session lifecycle hardening (encrypted TOTP, replay protection, recovery codes, refresh-token reuse detection, immediate access-token revocation) and full accounting/governance audit logging with DB-level immutability and hash chaining; (3) horizontal scalability via Redis-backed rate limiting & caching, S3-compatible receipt storage, readiness/metrics, and query/timeout hardening.

**Tech Stack:** Go 1.23+, Chi router, pgx/v5 (PostgreSQL 16 with RLS), go-redis/v9, AWS SDK v2 (S3/R2), Next.js (App Router, TypeScript), Docker Compose.

**Spec:** [full_security_scalability_audit.md](file:///C:/Users/sahan/.gemini/antigravity/brain/874fd2dc-f419-47ae-84fa-deb3ff22b19b/full_security_scalability_audit.md)

## Global Constraints

- All new SQL migrations start at `027_` in `backend/internal/database/migrations/` and must be idempotent where possible.
- All backend tests must pass with `go test ./...` from `backend/`; frontend tests must pass with `npm test` / `pnpm test` from `web/`.
- Production startup must fail fast on missing critical secrets (`JWT_PRIVATE_KEY_PEM`, `MFA_ENCRYPTION_KEY`) when `APP_ENV == "production"`, while keeping local dev ergonomic.
- Never break existing API response contracts for authenticated workspace or admin clients; additive fields only.
- Parameterized SQL (`$1, $2, ...`) only; zero string-interpolated user values.

## Review Focus

- **Superuser/table-owner RLS bypass:** Even with `FORCE ROW LEVEL SECURITY`, a PostgreSQL `SUPERUSER` bypasses RLS — every tenant-scoped repository query (`journals`, `approvals`, `policy_change_requests`) must enforce explicit `tenant_id` / hierarchy checks in SQL *and* run under a `NOBYPASSRLS` role in production.
- **MFA encryption key rotation & legacy plaintext rows:** Existing dev/staging rows with plaintext `mfa_secret` must not crash decryption; prefix encrypted values with `enc:v1:` so legacy values can be migrated or detected cleanly.
- **CSV export streaming & formula injection:** Both tenant (`AuditHandler.List`) and platform (`AuditHandler.Platform`) CSV exports must sanitize leading `=`, `+`, `-`, `@`, `\t`, `\r` via `auditCSVCell()` and enforce a hard row cap so exports cannot OOM or hit `WriteTimeout`.
- **Trusted proxy spoofing:** `X-Forwarded-For` and `X-Forwarded-Proto` must only be honored when `r.RemoteAddr` falls inside `TRUSTED_PROXIES` CIDRs; otherwise fall back to `r.RemoteAddr`.
- **Redis outage graceful degradation:** If `REDIS_URL` is unset in dev, fall back to bounded in-memory rate limiting/caching; in production, `/readyz` must report unhealthy if Postgres or Redis is unreachable.

---

### Task 1: Fix Cross-Tenant IDOR on Governance Policy Reviews & RLS Defense-in-Depth

**Files:**
- Create: `backend/internal/database/migrations/027_governance_rls_and_tenant_scoping.sql`
- Modify: `backend/internal/repository/workspace_repo.go`
- Modify: `backend/internal/repository/journal_repo.go`
- Modify: `backend/internal/repository/approval_repo.go`
- Test: `backend/tests/repository/journal_approval_repo_test.go`

**Interfaces:**
- Consumes: `IsTenantDescendantOrSelf(ctx context.Context, ancestorID, targetID uuid.UUID) (bool, error)`
- Produces: Tenant-scoped `ReviewPolicyChangeRequest`, `JournalRepository.FindByID(ctx, tenantID, id)`, `ApprovalRepository.FindByID(ctx, tenantID, id)`

- [ ] **Step 1: Write failing tests** in `backend/tests/repository/journal_approval_repo_test.go` asserting that:
  - `ReviewPolicyChangeRequest` rejects a `policy_change_requests.id` belonging to a non-descendant tenant with `ErrForbidden` / `ErrNotFound`.
  - `JournalRepository.FindByID` and `ApprovalRepository.FindByID` return `ErrNotFound` when queried with a mismatched `tenantID` even when connected as table owner.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/repository -run "TestCrossTenantIDOR|TestReviewPolicyChangeRequestIsolation" -v`
  Expected: FAIL
- [ ] **Step 3: Create migration `027_governance_rls_and_tenant_scoping.sql`** enabling and forcing RLS (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`) on `policy_change_requests` and `governance_policies` using `app.current_tenant_id`.
- [ ] **Step 4: Harden repositories**
  - In `workspace_repo.go` (`ReviewPolicyChangeRequest`): check `actorRole == RoleProductOwner` or `IsTenantDescendantOrSelf(ctx, actorTenantID, branchID)` before updating `policy_change_requests` or upserting `governance_policies`.
  - In `journal_repo.go` (`FindByID`) and `approval_repo.go` (`FindByID`): add explicit `AND tenant_id = $2` predicates (and join/filter `journal_line_items` by `journal_entry_id` verified for `tenant_id`).
- [ ] **Step 5: Run tests to verify pass**
  Run: `go test ./tests/repository/... -v`
  Expected: PASS
- [ ] **Step 6: Commit**
  `git commit -m "fix(security): enforce tenant isolation on governance reviews, journals, and approvals"`

---

### Task 2: HTTP Security Hardening (Trusted Proxies, Security Headers, Body Limits, CSV Sanitization, Receipt Validation)

**Files:**
- Create: `backend/internal/middleware/security_headers.go`
- Create: `backend/internal/middleware/trusted_ip.go`
- Modify: `backend/internal/config/config.go`
- Modify: `backend/internal/api/router.go`
- Modify: `backend/internal/api/handler/subscription_handler.go`
- Modify: `backend/internal/api/handler/audit_handler.go`
- Modify: `backend/internal/api/handler/system_admin_handler.go`
- Modify: `backend/internal/api/handler/tenant_inspect_handler.go`
- Test: `backend/tests/api/router_test.go`

**Interfaces:**
- Produces: `middleware.SecurityHeaders(appEnv string) func(http.Handler) http.Handler`, `middleware.TrustedRealIP(cidrs []netip.Prefix) func(http.Handler) http.Handler`

- [ ] **Step 1: Write failing tests** in `backend/tests/api/router_test.go` covering:
  - Security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`) present on API responses, plus `Strict-Transport-Security` when `appEnv == "production"`.
  - `TrustedRealIP` ignores spoofed `X-Forwarded-For` from untrusted peer IPs and honors it from configured CIDRs.
  - `UploadReceipt` rejects a `.pdf` file whose magic bytes are `<html><script>` (`400 Bad Request`); `ServeReceipt` returns `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment`.
  - `AuditHandler.List` (`?format=csv`) sanitizes cells starting with `=`, `+`, `-`, `@` and sets `Cache-Control: private, no-store`.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/api/... -run "TestSecurityHeaders|TestTrustedRealIP|TestReceiptMagicBytes|TestAuditCSV" -v`
  Expected: FAIL
- [ ] **Step 3: Implement middleware & handler fixes**
  - Add `TrustedProxies []netip.Prefix` parsed from `TRUSTED_PROXIES` in `config.go`; trim whitespace in `CORS_ALLOWED_ORIGINS` and reject `*` when `AllowCredentials` is true.
  - Replace `chimw.RealIP` in `router.go` with `middleware.TrustedRealIP(cfg.TrustedProxies)` and mount `middleware.SecurityHeaders(cfg.AppEnv)`.
  - In `subscription_handler.go`: inspect first 512 bytes with `http.DetectContentType` against `application/pdf`, `image/png`, `image/jpeg`; add `nosniff`, `Content-Disposition: attachment`, and `CSP: default-src 'none'; sandbox` in `ServeReceipt`.
  - In `audit_handler.go` (`List`): wrap CSV fields with `auditCSVCell()` and add `Cache-Control: private, no-store`.
  - Replace raw `json.NewDecoder(r.Body).Decode` with `DecodeJSON(w, r, ...)` in `UpsertPlanDefinition`, `UpdateSettings`, and `UpdateTenantStatus`.
- [ ] **Step 4: Run tests to verify pass**
  Run: `go test ./tests/api/... -v`
  Expected: PASS
- [ ] **Step 5: Commit**
  `git commit -m "fix(security): add trusted-proxy IP parsing, security headers, receipt MIME checks, and CSV sanitization"`

---

### Task 3: Frontend MFA Login Support & Security Headers

**Files:**
- Modify: `web/features/auth/login-screen.tsx`
- Modify: `web/features/auth/workspace-session.tsx`
- Modify: `web/next.config.mjs`
- Test: `web/tests/api-http.test.ts`

**Interfaces:**
- Consumes: `POST /api/v1/auth/login` returning `403` with `{ error, mfa_required: true }`

- [ ] **Step 1: Write failing test** in `web/tests/api-http.test.ts` verifying that `ApiError` preserves `status === 403` and `details.mfa_required === true` so `LoginScreen` transitions to the TOTP code step and resubmits `totp_code`.
- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm --dir web test` (or `npm --prefix web test`)
  Expected: FAIL
- [ ] **Step 3: Update `workspace-session.tsx`, `login-screen.tsx`, and `next.config.mjs`**
  - Extend `signIn` to accept optional `totpCode?: string` and pass it to `loginWithPassword`.
  - In `LoginScreen`: when `signIn` throws `ApiError` with `status === 403` and `details?.mfa_required`, display a 6-digit TOTP input step and resubmit with `totpCode`.
  - In `web/next.config.mjs`: add `headers()` setting `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a baseline `Content-Security-Policy`.
- [ ] **Step 4: Run frontend tests and build**
  Run: `pnpm --dir web test`
  Expected: PASS
- [ ] **Step 5: Commit**
  `git commit -m "fix(web): support MFA TOTP login flow and add Next.js security headers"`

---

### Task 4: Fail-Fast Production JWT Config, Alg/Issuer Pinning & Cookie Hardening

**Files:**
- Modify: `backend/cmd/server/main.go`
- Modify: `backend/internal/utils/jwt.go`
- Modify: `backend/internal/api/handler/auth_handler.go`
- Modify: `backend/internal/api/router.go`
- Modify: `backend/internal/service/auth_service.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Test: `backend/tests/utils/auth_test.go`, `backend/tests/api/handler/auth_cookie_test.go`

- [ ] **Step 1: Write failing tests** verifying:
  - `VerifyAccessToken` rejects non-`RS256` algorithms and mismatched `iss`.
  - `setRefreshCookie` always sets `Secure: true` in `production` and uses configured `refreshTTLDays` for `MaxAge`.
  - `AcceptInvitation` clears `invitation_hash` and `invitation_expires_at`.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/utils/... ./tests/api/handler/... -v`
  Expected: FAIL
- [ ] **Step 3: Implement fixes**
  - In `main.go`: fatal exit if `cfg.AppEnv == "production"` and `cfg.JWTPrivateKeyPEM == ""`.
  - In `jwt.go`: pass `jwt.WithValidMethods([]string{jwt.SigningMethodRS256.Alg()})` and `jwt.WithIssuer("bookkeeper-api")`.
  - In `auth_handler.go`: pass `appEnv` and `refreshTTL` into `AuthHandler`; always set `Secure: true` in production; use `int(refreshTTL.Seconds())` for `MaxAge`.
  - In `router.go`: apply auth rate limiter to `/auth/refresh`, `/auth/change-password`, `/auth/mfa/enable`, and `/auth/mfa/disable`.
  - In `auth_service.go`: run dummy `bcrypt.CompareHashAndPassword` when tenant/user lookup misses on `Login`.
  - In `auth_repo.go`: clear `invitation_hash = NULL, invitation_expires_at = NULL` in `AcceptInvitation`.
- [ ] **Step 4: Run tests to verify pass**
  Run: `go test ./tests/utils/... ./tests/api/handler/... ./tests/repository/... -v`
  Expected: PASS
- [ ] **Step 5: Commit**
  `git commit -m "fix(auth): pin RS256/issuer, fail fast on missing prod JWT key, harden cookies and rate limits"`

---

### Task 5: MFA Encryption at Rest, Replay Protection & Single-Use Recovery Codes

**Files:**
- Create: `backend/internal/database/migrations/028_mfa_hardening.sql`
- Create: `backend/internal/utils/crypto.go`
- Modify: `backend/internal/config/config.go`
- Modify: `backend/internal/utils/totp.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Modify: `backend/internal/service/auth_service.go`
- Test: `backend/tests/utils/auth_test.go`

**Interfaces:**
- Produces: `utils.EncryptSecret(key []byte, plaintext string) (string, error)`, `utils.DecryptSecret(key []byte, ciphertext string) (string, error)` (using `enc:v1:` prefix + AES-256-GCM)

- [ ] **Step 1: Write failing tests** for `EncryptSecret`/`DecryptSecret` round-trip, TOTP replay rejection on same time step, recovery code verification & single-use consumption, and `DisableMFA` requiring `totp_code`.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/utils/... ./tests/repository/... -v`
  Expected: FAIL
- [ ] **Step 3: Create migration `028_mfa_hardening.sql`** adding `mfa_last_used_step BIGINT` on `users` and `user_mfa_recovery_codes (id, user_id, code_hash, used_at, created_at)`.
- [ ] **Step 4: Implement AES-256-GCM secret encryption, replay tracking, and recovery codes**
  - Add `MFAEncryptionKey` (`MFA_ENCRYPTION_KEY`) in `config.go` (fail fast in production if unset).
  - Encrypt `mfa_secret` on save; decrypt on verify (supporting `enc:v1:` prefix).
  - Return matched `step int64` from `VerifyTOTPCode` and reject if `step <= user.MFALastUsedStep`; update `mfa_last_used_step` on success.
  - Generate 8 single-use recovery codes (stored as SHA-256 hashes) on `EnableMFA` and return them once.
  - Require `totp_code` (or recovery code) in `DisableMFA`.
- [ ] **Step 5: Run tests to verify pass**
  Run: `go test ./tests/utils/... ./tests/repository/... -v`
  Expected: PASS
- [ ] **Step 6: Commit**
  `git commit -m "feat(auth): encrypt TOTP secrets at rest, add replay protection and recovery codes"`

---

### Task 6: Refresh Token Family Reuse Detection, Immediate Access-Token Revocation & Session Metadata

**Files:**
- Create: `backend/internal/database/migrations/029_session_revocation_and_metadata.sql`
- Modify: `backend/internal/utils/jwt.go`
- Modify: `backend/internal/repository/auth_repo.go`
- Modify: `backend/internal/service/auth_service.go`
- Modify: `backend/internal/middleware/auth.go`
- Test: `backend/tests/repository/auth_identity_test.go`

- [ ] **Step 1: Write failing tests** asserting:
  - Replaying an already-revoked refresh token revokes the entire `family_id` and emits `AUTH.REFRESH_TOKEN_REUSE`.
  - After `Logout`, `LogoutAll`, `RevokeSession`, or `ChangePassword`, `VerifyAccessIdentity` rejects the previously issued access token immediately.
  - `ListActiveSessions` returns `ip_address`, `user_agent`, `last_used_at`, and `is_current`.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/repository -run "TestRefreshTokenReuse|TestImmediateAccessRevocation|TestSessionMetadata" -v`
  Expected: FAIL
- [ ] **Step 3: Create migration `029_session_revocation_and_metadata.sql`** adding `family_id UUID`, `ip_address INET`, `user_agent TEXT`, `last_used_at TIMESTAMPTZ` to `refresh_tokens`, and `tokens_valid_after TIMESTAMPTZ` to `users`.
- [ ] **Step 4: Implement revocation & metadata**
  - Include `SessionID` (`sid`) in JWT claims (`jwt.go`).
  - Update `VerifyAccessIdentity` (`auth_repo.go` + `middleware/auth.go`) to check `iat >= users.tokens_valid_after` and that `sid` is not revoked in `refresh_tokens`.
  - In `ConsumeRefreshToken`: if token exists with `revoked_at IS NOT NULL`, revoke all rows with the same `family_id` and return `ErrRefreshTokenReused` so `AuthService.Refresh` logs `AUTH.REFRESH_TOKEN_REUSE`.
  - Update `LogoutAll` and `ChangePassword` to bump `users.tokens_valid_after = NOW()`.
- [ ] **Step 5: Run tests to verify pass**
  Run: `go test ./tests/repository/... -v`
  Expected: PASS
- [ ] **Step 6: Commit**
  `git commit -m "feat(auth): add refresh token reuse detection, immediate access revocation, and session metadata"`

---

### Task 7: Full Audit Coverage for `WorkspaceService` & RBAC Denials

**Files:**
- Modify: `backend/cmd/server/main.go`
- Modify: `backend/internal/service/workspace_service.go`
- Modify: `backend/internal/middleware/rbac.go`
- Modify: `backend/internal/api/router.go`
- Test: `backend/tests/service/audit_service_test.go`, `backend/tests/middleware/rbac_test.go`

- [ ] **Step 1: Write failing tests** asserting:
  - `WorkspaceService` emits audit events with `BeforeJSON`/`AfterJSON` on `CreateAccount`, `UpdateAccount`, `CreateTransaction`, `CreateInvoice`, `SendInvoice`, `CancelInvoice`, `RecordInvoicePayment`, `CreateBill`, `RecordBillPayment`, `SaveBranchCapabilities`, `UpsertGovernancePolicy`, and `ReviewPolicyChangeRequest`.
  - `RequirePermission` / `RequireRoles` emits `AUTHZ.DENIED` on `403`.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/service/... ./tests/middleware/... -v`
  Expected: FAIL
- [ ] **Step 3: Wire `AuditLogger` into `WorkspaceService` and `rbac.go`**
  - Inject `AuditLogger` into `NewWorkspaceService(repo, auditSvc)` and emit structured audit entries on all financial and governance mutations.
  - Pass optional `AuditLogger` to RBAC middleware (or retrieve from context/struct) to emit `AUTHZ.DENIED` on `403`.
- [ ] **Step 4: Run tests to verify pass**
  Run: `go test ./tests/service/... ./tests/middleware/... -v`
  Expected: PASS
- [ ] **Step 5: Commit**
  `git commit -m "feat(audit): audit all workspace accounting/governance mutations and RBAC denials"`

---

### Task 8: Audit Log Immutability, Hash Chaining, `request_id` Correlation & PII Redaction

**Files:**
- Create: `backend/internal/database/migrations/030_audit_log_immutability_and_hash_chain.sql`
- Modify: `backend/internal/models/audit.go`
- Modify: `backend/internal/service/audit_service.go`
- Modify: `backend/internal/repository/audit_repo.go`
- Test: `backend/tests/service/audit_service_test.go`, `backend/tests/repository/audit_workflow_repo_test.go`

- [ ] **Step 1: Write failing tests** asserting:
  - `UPDATE` and `DELETE` on `audit_logs` are rejected by PostgreSQL trigger.
  - `AuditService.Log` redacts keys matching `password`, `token`, `secret`, `totp`, `authorization`, `cookie` recursively in `BeforeJSON`, `AfterJSON`, and `Metadata`.
  - `AttachClient(ctx)` populates `RequestID` from `chimw.GetReqID(ctx)`.
  - Sequential audit entries for a tenant form a valid SHA-256 `prev_hash` -> `record_hash` chain.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/service/... ./tests/repository/... -v`
  Expected: FAIL
- [ ] **Step 3: Create migration `030_audit_log_immutability_and_hash_chain.sql`**
  - Add `request_id TEXT`, `seq_num BIGINT`, `prev_hash TEXT`, `record_hash TEXT`, `previous_country TEXT` to `audit_logs`.
  - Change `tenant_id` FK from `ON DELETE CASCADE` to `ON DELETE RESTRICT`.
  - Add `BEFORE UPDATE OR DELETE` trigger raising an exception (`audit_logs is immutable`).
  - Add composite index `(actor_id, event_type, status, created_at DESC)` and `pg_trgm` / lower-text indexes for search.
- [ ] **Step 4: Implement redaction, `request_id`, and hash chaining** in `audit_service.go` and `audit_repo.go`.
- [ ] **Step 5: Run tests to verify pass**
  Run: `go test ./tests/service/... ./tests/repository/... -v`
  Expected: PASS
- [ ] **Step 6: Commit**
  `git commit -m "feat(audit): enforce DB immutability, SHA-256 hash chaining, request_id, and PII redaction"`

---

### Task 9: Distributed Redis Rate Limiting & Auth/Subscription Caching

**Files:**
- Create: `backend/internal/middleware/redis_ratelimit.go`
- Create: `backend/internal/middleware/redis_cache.go`
- Modify: `backend/go.mod` (add `github.com/redis/go-redis/v9`)
- Modify: `backend/cmd/server/main.go`
- Modify: `backend/internal/middleware/ratelimit.go`
- Modify: `backend/internal/middleware/auth.go`
- Modify: `backend/internal/middleware/subscription.go`
- Test: `backend/tests/middleware/scalability_test.go`

- [ ] **Step 1: Write failing tests** in `backend/tests/middleware/scalability_test.go` for bounded `MemoryRateLimitStore` max-entries cap, Redis `RateLimitStore` interface compliance, and cached `VerifyAccessIdentity` / `HasFeature` invalidation.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/middleware/... -v`
  Expected: FAIL
- [ ] **Step 3: Implement Redis rate limiter and cache**
  - Add `maxEntries` cap to `MemoryRateLimitStore` (fallback when `REDIS_URL` is empty).
  - Implement `RedisRateLimitStore` using atomic Lua sliding-window counter.
  - Wrap `VerifyAccessIdentity` and `HasFeature` with a short-TTL (e.g., 30s) Redis cache with explicit key invalidation on role/status/subscription mutations.
- [ ] **Step 4: Run tests to verify pass**
  Run: `go test ./tests/middleware/... -v`
  Expected: PASS
- [ ] **Step 5: Commit**
  `git commit -m "feat(scalability): add Redis-backed rate limiting and identity/subscription caching"`

---

### Task 10: S3-Compatible Receipt Storage & Bounded Query/Export Hardening

**Files:**
- Create: `backend/internal/storage/s3_receipt_store.go`
- Modify: `backend/internal/config/config.go`
- Modify: `backend/cmd/server/main.go`
- Modify: `backend/internal/database/connection.go`
- Modify: `backend/internal/api/handler/audit_handler.go`
- Modify: `backend/internal/repository/audit_repo.go`
- Test: `backend/tests/storage/receipt_store_test.go`, `backend/internal/api/handler/platform_audit_test.go`

- [ ] **Step 1: Write failing tests** asserting:
  - `AuditHandler.Platform` CSV export caps rows (e.g., max `10,000` rows per sync request) instead of unbounded `LIMIT NULLIF(0,0)`.
  - `PlatformEvents` reads denormalized `previous_country` instead of executing a correlated subquery.
  - `connection.go` reads `DB_MAX_CONNS`, `DB_MIN_CONNS`, and `DB_MAX_CONN_IDLE_TIME` from config.
- [ ] **Step 2: Run tests to verify failure**
  Run: `go test ./tests/storage/... ./internal/api/handler/... -v`
  Expected: FAIL
- [ ] **Step 3: Implement S3 receipt store & query/pool hardening**
  - Add `S3ReceiptStore` implementing `ReceiptStore` when `RECEIPT_S3_BUCKET` is set (keeping `LocalReceiptStore` for local dev).
  - Make pgxpool settings env-configurable in `connection.go`.
  - Cap synchronous CSV exports in `audit_handler.go` and remove the correlated subquery in `audit_repo.go` (`PlatformEvents`).
- [ ] **Step 4: Run tests to verify pass**
  Run: `go test ./...`
  Expected: PASS
- [ ] **Step 5: Commit**
  `git commit -m "feat(scalability): add S3 receipt store, configurable DB pool, and bounded audit exports"`

---

### Task 11: Readiness Probe, Aligned Timeouts & Container/Compose Hardening

**Files:**
- Modify: `backend/internal/api/router.go`
- Modify: `backend/cmd/server/main.go`
- Modify: `backend/Dockerfile`
- Modify: `docker-compose.yml`
- Test: `backend/tests/api/router_test.go`

- [ ] **Step 1: Write failing test** in `backend/tests/api/router_test.go` verifying `/readyz` returns `200 OK` when DB ping succeeds and `503 Service Unavailable` when DB ping fails.
- [ ] **Step 2: Run test to verify failure**
  Run: `go test ./tests/api/... -run TestReadyz -v`
  Expected: FAIL
- [ ] **Step 3: Implement `/readyz`, timeout alignment, and Docker hardening**
  - Add `GET /readyz` pinging Postgres (and Redis if configured).
  - In `main.go`: set `ReadHeaderTimeout: 5 * time.Second`, `WriteTimeout: 35 * time.Second` (aligned above `chimw.Timeout(30s)`).
  - In `backend/Dockerfile`: add non-root `USER appuser`.
  - In `docker-compose.yml`: fix `PLATFORM_OWNER_*` -> `PRODUCT_OWNER_*`, bind Postgres/Redis to `127.0.0.1`, and add Redis `--requirepass`.
- [ ] **Step 4: Run full test suite**
  Run: `go test ./...`
  Expected: PASS
- [ ] **Step 5: Commit**
  `git commit -m "chore(ops): add /readyz probe, align HTTP timeouts, and harden Dockerfile and compose"`
