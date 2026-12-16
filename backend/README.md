# Book-Keeper Backend (Go + Chi + PostgreSQL)

## Quick Start

```powershell
# 1. Start local PostgreSQL 15 & Redis 7 from repo root
docker compose --profile local-db up -d

# 2. Run API server (auto-applies embedded SQL migrations on startup)
cd backend
go run ./cmd/server
```

Server listens on `http://localhost:8080`.

To use Neon with the Docker backend, set `NEON_DATABASE_URL` in the repository
root `.env`, then start the backend without the `local-db` profile:

```powershell
docker compose --profile full up -d backend
```

Redis still runs locally; the local PostgreSQL service is omitted.

## Tests

```powershell
cd backend
go test -v ./...
```

## Implemented Endpoints (Phase 1: Auth, RBAC & Tenants)

| Method | Endpoint | Auth / Permission | Purpose |
|---|---|---|---|
| `GET` | `/health`, `/api/v1/health` | Public | Health check |
| `POST` | `/api/v1/auth/register` | Public | Register a Firm + initial `firm_admin` |
| `POST` | `/api/v1/auth/login` | Public | Login (`tenant_domain`, `email`, `password`) → RS256 JWT + refresh token |
| `POST` | `/api/v1/auth/refresh` | Public | Rotate refresh token → new access + refresh token pair |
| `POST` | `/api/v1/auth/logout` | Public | Revoke refresh token |
| `POST` | `/api/v1/auth/forgot-password` | Public | Email a single-use reset link valid for 30 minutes. The response never contains the token. |
| `POST` | `/api/v1/auth/reset-password` | Public | Reset password with token & revoke active sessions |
| `GET` | `/api/v1/auth/me` | Bearer JWT | Get authenticated user & tenant profile |
| `POST` | `/api/v1/auth/change-password` | Bearer JWT | Change password & revoke active sessions |
| `GET` | `/api/v1/tenants` | Bearer JWT | List current tenant and descendant businesses/branches |
| `POST` | `/api/v1/tenants` | `businesses:manage` | Create child `business` or `branch` |
| `PATCH` | `/api/v1/tenants/{id}` | `businesses:manage` | Update tenant name or metadata (VAT rate, settings) |
| `PATCH` | `/api/v1/tenants/{id}/status` | `businesses:manage` | Set tenant status (`active`, `inactive`, `suspended`) |
| `GET` | `/api/v1/users` | `users:manage` | List users (supports `?tenant_id=<uuid>` for child branches) |
| `POST` | `/api/v1/users` | `users:manage` | Create user (enforces role hierarchy; supports child `tenant_id`) |
| `PATCH` | `/api/v1/users/{id}/status` | `users:manage` | Set user status (`active` / `inactive`) |
| `PATCH` | `/api/v1/users/{id}/role` | `users:manage` | Reassign user RBAC role & revoke active refresh tokens |
| `GET` | `/api/v1/admin/firms` | `firms:manage` | Product Owner: list all firms across the platform |
| `GET` | `/api/v1/admin/users` | `firms:manage` | Product Owner: monitor all platform users |
| `GET` | `/api/v1/audit-logs` | `audit:view` | List tenant audit trail (`?event_type=&resource_type=&limit=&offset=&format=csv`) |
| `GET` | `/api/v1/subscriptions/current` | Bearer JWT | Get current branch subscription & `read_only` status |
| `GET` | `/api/v1/subscriptions/payments` | Bearer JWT | List manual subscription payment history |
| `GET` | `/api/v1/subscriptions/expiring` | `subscription:manage` | List subscriptions expiring within `?days=7` |
| `PUT` | `/api/v1/subscriptions` | `subscription:manage` | Assign/update branch subscription plan & period |
| `POST` | `/api/v1/subscriptions/payments` | `subscription:manage` | Record manual payment (LKR) & extend active period |
| `PATCH` | `/api/v1/subscriptions/status` | `subscription:manage` | Override subscription status (`active`, `past_due`, `expired`, `cancelled`, `suspended`) |
| `GET` | `/api/v1/approvals` | Bearer JWT | List approval queue (`?state=pending_approval`) |
| `GET` | `/api/v1/approvals/{id}` | Bearer JWT | Get single approval request details |
| `POST` | `/api/v1/approvals` | `journal:write` + Active Sub | Submit draft entry/document to approval queue |
| `POST` | `/api/v1/approvals/{id}/approve` | `journal:approve` + Active Sub | Approve pending request (separation-of-duties enforced) |
| `POST` | `/api/v1/approvals/{id}/reject` | `journal:approve` + Active Sub | Reject pending request with mandatory reason |
| `POST` | `/api/v1/approvals/{id}/post` | `journal:post` + Active Sub | Finalize/post approved request (immutable) |
| `POST` | `/api/v1/approvals/{id}/cancel` | `journal:write` + Active Sub | Cancel non-posted request |
| `POST` | `/api/v1/approvals/{id}/resubmit` | `journal:write` + Active Sub | Resubmit rejected request back to `pending_approval` |
