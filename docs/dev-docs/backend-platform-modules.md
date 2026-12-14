# Backend Platform Modules (Living Implementation Reference)

**Owner:** Sahan (Backend Developer 1)  
**Status:** MVP Complete — Merged on `develop`  
**Tests:** `cd backend && go test -count=1 ./tests/...` (10/10 passing)

---

## 1. Implemented Modules & Database Migrations

| Migration | Tables / Changes | RLS Enabled |
|---|---|---|
| `001_init_auth_and_tenants.sql` | `tenants` (Firm → Business → Branch), `users`, `refresh_tokens` | Yes |
| `002_auth_hardening.sql` | `users.failed_login_attempts`, `users.locked_until`, `password_reset_tokens` | Yes |
| `004_audit_logs.sql` | Append-only `audit_logs` | Yes |
| `005_subscriptions.sql` | `subscriptions`, `subscription_payments` (LKR) | Yes |
| `006_approval_workflow.sql` | `approval_requests` state machine | Yes |

*(All migrations use Goose `-- +goose Up` / `-- +goose Down` and run automatically on server boot via `internal/database/connection.go`.)*

---

## 2. Implemented API Endpoints (33 Total)

- **Health (2):** `GET /health`, `GET /api/v1/health`
- **Authentication (8):** `POST /api/v1/auth/{register,login,refresh,logout,forgot-password,reset-password,change-password}`, `GET /api/v1/auth/me`
- **Company & Branch Management (4):** `GET/POST /api/v1/tenants`, `PATCH /api/v1/tenants/{id}`, `PATCH /api/v1/tenants/{id}/status`
- **User Management (4):** `GET/POST /api/v1/users`, `PATCH /api/v1/users/{id}/status`, `PATCH /api/v1/users/{id}/role`
- **Product Owner Backoffice (2):** `GET /api/v1/admin/firms`, `GET /api/v1/admin/users`
- **Audit Logs (1):** `GET /api/v1/audit-logs` (supports `?event_type=&resource_type=&limit=&offset=&format=csv`)
- **Subscriptions (6):** `GET /api/v1/subscriptions/{current,payments,expiring}`, `PUT /api/v1/subscriptions`, `POST /api/v1/subscriptions/payments`, `PATCH /api/v1/subscriptions/status`
- **Approval Workflow (7):** `GET/POST /api/v1/approvals`, `GET /api/v1/approvals/{id}`, `POST /api/v1/approvals/{id}/{approve,reject,post,cancel,resubmit}`

---

## 3. Security & Architecture Decisions Recorded During Development

- **Access Token TTL:** Standardized on **15 minutes** (configurable via `JWT_ACCESS_TTL_MINUTES`), resolving the 15m vs 24h conflict in original specs.
- **Router:** Standardized on **Chi v5** with structured `slog` request logging (`internal/middleware/logging.go`).
- **Role Escalation Guard:** `models.CanManageRole(actorRole, targetRole)` prevents any user from assigning or modifying a role equal to or higher than their own.
- **Separation of Duties:** Submitters cannot approve their own approval requests (`ErrSelfApproval` → `403 Forbidden`), except `firm_admin` and `product_owner`.
- **Read-Only Expiry:** `middleware.RequireActiveSubscription` allows `GET/HEAD/OPTIONS` and returns `402 Payment Required` on mutating requests when a branch subscription is expired or suspended.
- **Test Layout:** All Go unit tests live in `backend/tests/` using black-box `*_test` packages.
