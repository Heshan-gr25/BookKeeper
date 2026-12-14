# Original Specification vs. Implemented MVP (Change & Deviation Log)

> **Purpose:** Documents every place where the live MVP implementation on `develop` intentionally differs from, clarifies, or extends the frozen original specs (`docs/01.*`–`docs/06.*`). Original specification documents are **never** edited directly.

---

## 1. Conflicts in Original Specs Resolved in Code

| Topic | Conflict in Original Docs | Implemented Decision | Reason |
|---|---|---|---|
| **Access Token TTL** | `Non-Functional-Requirements.md`, `Golden-Path.md`, `system-architecture.md` say **15 min** vs. `README.md`, `CLAUDE.md`, `login.md` say **24 hours** | **15 minutes** (configurable via `JWT_ACCESS_TTL_MINUTES`), with 30-day rotating refresh tokens | Stronger security posture matching NFR & Golden Path; still env-configurable. |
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
| **Separation of Duties (Approvals)** | `accounting-rules.md` allows `accountant`+ to approve | Added `ErrSelfApproval` (`403 Forbidden`) blocking submitters from approving their own request (`firm_admin` & `product_owner` may override) | Strengthens internal financial control (LRS 17 compliance). |
| **Approval Workflow Table** | `ddl.md` defines state only on `journal_entries` | Added dedicated `approval_requests` table (`006_approval_workflow.sql`) supporting `journal_entry`, `invoice`, `petty_cash`, `adjustment` + `/resubmit` | Lets Backend Dev 1 ship Approval Queue & Kavishaka build Approval Queue UI independently of Backend Dev 2's journal tables. |
| **Subscription Read-Only Enforcement** | `Development-Plan.md` & `subscription-lifecycle.md` specify read-only on expiry | Implemented `middleware.RequireActiveSubscription` allowing `GET/HEAD/OPTIONS` and returning **`402 Payment Required`** on writes when expired/suspended | Enforces read-only mode uniformly across mutating routes while keeping subscription renewal endpoints accessible. |
| **Audit Log Export** | `audit-trail-design.md` defines JSON audit schema | Wired automatic logging across Auth, Users, Tenants, Subscriptions, and Approvals + added **`?format=csv`** export on `GET /api/v1/audit-logs` | Enables 1-click compliance export from Kavishaka's Audit Logs UI. |
| **Database Migrations** | `backend-structure.md` mentions SQL files + Goose | Embedded migrations (`//go:embed migrations/*.sql`) auto-applied via **Goose v3** on startup (`001`, `002`, `004`, `005`, `006`) | Zero manual CLI step for developers on local boot. |
| **Request Body DoS Protection** | Not explicitly specified in `backend-structure.md` | Added 1 MiB `http.MaxBytesReader` cap in `handler.DecodeJSON` | Prevents memory exhaustion from oversized JSON payloads. |
| **Go Test Directory Layout** | Standard Go puts `*_test.go` next to source files | Placed all backend unit tests in **`backend/tests/`** (black-box `*_test` packages) | Matches team repository convention documented in `AGENTS.md`. |

---

## 3. Items Intentionally Deferred to Post-MVP / Production Hardening

| Item | Original Spec Reference | Current MVP Behavior | Production Action Required |
|---|---|---|---|
| **Production RLS DB Role** | `database-architecture.md` | Local Docker uses superuser `bookkeeper` (superusers bypass RLS in Postgres) | Create a non-superuser app role and add `FORCE ROW LEVEL SECURITY` before production deploy. |
| **Persistent RS256 Keys** | `security.md` | Generates ephemeral 2048-bit RSA keypair if `JWT_PRIVATE_KEY_PEM` is unset | Set persistent `JWT_PRIVATE_KEY_PEM` / `JWT_PUBLIC_KEY_PEM` in production secrets. |
| **SMTP Email Delivery** | `login.md` | Logs/returns `dev_reset_token` in `development` | Plug in SMTP/Resend/SES provider and disable `dev_reset_token` in production (`APP_ENV=production` already hides it). |
| **Kubernetes / Prometheus / Grafana** | `deployment-devops.md` | Local Docker Compose (PostgreSQL 15 + Redis 7) | Deploy MVP via Docker Compose + Nginx on VPS first; scale to K8s later. |
