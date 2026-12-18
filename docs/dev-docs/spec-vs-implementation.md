# Original Specification vs. Implemented MVP (Change & Deviation Log)

> **Purpose:** Documents every place where the current MVP implementation intentionally differs from, clarifies, or extends the frozen original specs (`docs/01.*`–`docs/06.*`). Original specification documents are **never** edited directly. See [Authentication and Workflow Contracts](./auth-workflow-contracts.md) for the active role, token, approval, audit, and subscription behavior.

---

## 1. Conflicts in Original Specs Resolved in Code

| Topic | Conflict in Original Docs | Implemented Decision | Reason |
|---|---|---|---|
| **Access Token TTL** | `Non-Functional-Requirements.md`, `Golden-Path.md`, `system-architecture.md` say **15 min** vs. `README.md`, `CLAUDE.md`, `login.md` say **24 hours** | **15 minutes by default** (configurable via `JWT_ACCESS_TTL_MINUTES`); rotating 30-day refresh tokens are held in scope-specific HttpOnly cookies, not JSON or browser storage | Stronger security posture matching NFR & Golden Path; still env-configurable. |
| **Go HTTP Router** | `CLAUDE.md` uses Echo code snippets vs. `tech-stack.md` and `backend-structure.md` specify **Chi** | **Chi v5** (`github.com/go-chi/chi/v5`) + `slog` structured `RequestLogger` | Matches `tech-stack.md` & `backend-structure.md`; Echo snippets in `CLAUDE.md` treated as illustrative. |
| **Posted Entry Immutability** | `accounting-rules.md` table lists `Posted → Cancelled` vs. `Golden-Path.md` & `Development-Plan.md` state posted entries are **immutable** (fix via reversing entries) | **Immutable once `posted`** (`CanTransitionApproval` returns `false` from `posted`) | Enforces strict double-entry auditability; corrections must use reversing entries. |

---

## 2. Explicit Changes & Enhancements vs. Original Specs

| Area | Original Spec Reference | What Changed in Implementation | Why |
|---|---|---|---|
| **API Route Prefix** | `login.md` shows `/auth/register`, `/auth/login` | Mounted all routes under **`/api/v1/...`** (e.g., `/api/v1/auth/login`), with `/health` also available at root | Clean API versioning matching `openapi.yaml` and future-proofing v2. |
| **Firm Onboarding (Product Owner Only)** | `User-Roles-and-Permissions.md` & `Golden-Path.md` specify Product Owner creates Firms via Backoffice | Disabled public `POST /api/v1/auth/register`; moved Firm creation to **`POST /api/v1/admin/firms`** (`product_owner` only), added startup Product Owner bootstrap (`platform` / `owner@bookkeeper.lk` in dev), and added dedicated **`/admin`** backoffice UI | Matches B2B managed onboarding spec and prevents unauthorized public firm creation. |
| **Branch User Login** | `login.md` looks up user directly under `tenant_domain` | Implemented **recursive CTE** (`FindUserByEmailInHierarchy`) searching Firm → Business → Branch and verifying both Firm & Branch are `active` | Only Firms have a `domain`; branch users have `tenant_id = branch_id` and otherwise could not log in. |
| **Brute-Force Lockout Storage** | `error-handling.md` specifies 15-min lockout after failed logins | Implemented directly in PostgreSQL (`users.failed_login_attempts`, `users.locked_until` in `002_auth_hardening.sql`) returning `429 Too Many Requests` after 5 failures | Survives Redis restarts and works with zero extra Redis setup in MVP. |
| **Password Reset Delivery** | `Golden-Path.md` / `login.md` specify email/OTP delivery | Added `password_reset_tokens` (`002_auth_hardening.sql`) + `/forgot-password` & `/reset-password`; in `APP_ENV=development` returns `dev_reset_token` | Unblocks full password-reset testing before an SMTP provider is connected. |
| **Password Max Length** | `login.md` specifies min 8 chars + complexity | Added **72-byte max length** check (`ErrPasswordTooLong` → `400 Bad Request`) | Prevents `bcrypt.GenerateFromPassword` from throwing a `500` on >72-byte inputs. |
| **Role-Escalation Guard** | `User-Roles-and-Permissions.md` lists capabilities per role | Added strict numeric rank check `models.CanManageRole(actor, target)` on user creation, status change, and role reassignment | Prevents `branch_admin` or `firm_admin` from escalating privileges to an equal or higher role. |
| **Separation of Duties (Approvals)** | `accounting-rules.md` allows `accountant`+ to approve | A submitter cannot approve their own journal request; `firm_admin` and `product_owner` are the only role exceptions. The server returns **`403 Forbidden`** for a disallowed self-approval. | Enforces separation of duties while retaining the approved administrative exception. |
| **Approval Workflow Source of Truth** | `ddl.md` defines journal state on `journal_entries`; earlier development notes implied other entity types were live | The queue currently supports **journal entries only**. `approval_requests` tracks the queue, while `journal_entries` remains the accounting source of truth; both states and the audit event transition atomically. Posted entries are immutable. | Prevents queue state from diverging from ledger state and avoids presenting unsupported entity workflows as implemented. |
| **Subscription Read-Only and Entitlements** | `Development-Plan.md` and `subscription-lifecycle.md` specify read-only on expiry; plan feature availability was not represented | Missing, past-due, expired, cancelled, suspended, or out-of-period subscriptions are read-only for writes (**`402 Payment Required`**). Plan entitlements are checked separately; approval workflow denial returns **`403 Forbidden`**. Missing/inactive plans fail closed. | Keeps subscription status and plan capability as distinct authorization checks while preserving billing access. |
| **Audit Log Role Access** | Original permissions matrix allows all roles | General audit logs are restricted to Product Owner, Firm Administrator, Business Owner, and Branch Admin. Operational and Viewer roles cannot gain access through branch overrides. See [policy](./audit-access-policy.md). | Least privilege; security activity is restricted to roles with oversight responsibilities. |
| **Audit Log Export and Reliability** | `audit-trail-design.md` defines an audit schema | `GET /api/v1/audit-logs` and CSV export require `audit:view` and include the authenticated tenant hierarchy only. Product Owner scope covers the platform hierarchy. Critical successful changes surface audit persistence failures; journal workflow changes and logout of a known refresh token persist their audit events with the state change. Failed-login/MFA-failure logging remains best-effort. | Provides hierarchy-scoped compliance access and documents the current reliability boundary. |
| **Database Migrations** | `backend-structure.md` mentions SQL files + Goose | Embedded migrations (`//go:embed migrations/*.sql`) auto-applied via **Goose v3** on startup (`001`, `002`, `004`, `005`, `006`) | Zero manual CLI step for developers on local boot. |
| **Request Body DoS Protection** | Not explicitly specified in `backend-structure.md` | Added 1 MiB `http.MaxBytesReader` cap in `handler.DecodeJSON` | Prevents memory exhaustion from oversized JSON payloads. |
| **Go Test Directory Layout** | Standard Go puts `*_test.go` next to source files | Placed all backend unit tests in **`backend/tests/`** (black-box `*_test` packages) | Matches team repository convention documented in `AGENTS.md`. |
| **Invoice Discount Percentages & Governance Cap** | `max_discount_percent` exists on the governance policy (default `5.00`, exposed in Settings) but was never enforced; the live create path (`POST /api/v1/invoices`) taxed the undiscounted gross, while the legacy `Invoice.ValidateDraft` validator taxes the discounted net | Per-line and invoice-wide percentage discounts are now applied on invoice creation. The governance **`max_discount_percent` is enforced**: a line or invoice discount above the cap is rejected with **`400 Bad Request`** naming the cap (not routed to approval). The live create path now **computes VAT on the discounted net**, matching `Invoice.ValidateDraft`. | Resolves the gross-vs-discounted-net gap and honours an existing policy setting that had no effect. |

---

## 3. Items Intentionally Deferred to Post-MVP / Production Hardening

| Item | Original Spec Reference | Current MVP Behavior | Production Action Required |
|---|---|---|---|
| **Production RLS DB Role** | `database-architecture.md` | Local Docker uses superuser `bookkeeper` (superusers bypass RLS in Postgres) | Create a non-superuser app role and add `FORCE ROW LEVEL SECURITY` before production deploy. |
| **Persistent RS256 Keys** | `security.md` | Generates ephemeral 2048-bit RSA keypair if `JWT_PRIVATE_KEY_PEM` is unset | Set persistent `JWT_PRIVATE_KEY_PEM` / `JWT_PUBLIC_KEY_PEM` in production secrets. |
| **SMTP Email Delivery** | `login.md` | Logs/returns `dev_reset_token` in `development` | Plug in SMTP/Resend/SES provider and disable `dev_reset_token` in production (`APP_ENV=production` already hides it). |
| **Kubernetes / Prometheus / Grafana** | `deployment-devops.md` | Local Docker Compose (PostgreSQL 15 + Redis 7) | Deploy MVP via Docker Compose + Nginx on VPS first; scale to K8s later. |
