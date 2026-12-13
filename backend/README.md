# Book-Keeper Backend (Go + Chi + PostgreSQL)

## Quick Start

```powershell
# 1. Start PostgreSQL 15 & Redis 7 from repo root
docker compose up -d

# 2. Run API server (auto-applies embedded SQL migrations on startup)
cd backend
go run ./cmd/server
```

Server listens on `http://localhost:8080`.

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
| `POST` | `/api/v1/auth/forgot-password` | Public | Issue one-time reset token (returned as `dev_reset_token` in `development`) |
| `POST` | `/api/v1/auth/reset-password` | Public | Reset password with token & revoke active sessions |
| `GET` | `/api/v1/auth/me` | Bearer JWT | Get authenticated user & tenant profile |
| `POST` | `/api/v1/auth/change-password` | Bearer JWT | Change password & revoke active sessions |
| `GET` | `/api/v1/tenants` | Bearer JWT | List current tenant and descendant businesses/branches |
| `POST` | `/api/v1/tenants` | `businesses:manage` | Create child `business` or `branch` |
| `GET` | `/api/v1/users` | `users:manage` | List users (supports `?tenant_id=<uuid>` for child branches) |
| `POST` | `/api/v1/users` | `users:manage` | Create user (enforces role hierarchy; supports child `tenant_id`) |
| `PATCH` | `/api/v1/users/{id}/status` | `users:manage` | Set user status (`active` / `inactive`) |
| `GET` | `/api/v1/audit-logs` | `audit:view` | List tenant audit trail (`?event_type=&resource_type=&limit=&offset=`) |
| `GET` | `/api/v1/subscriptions/current` | Bearer JWT | Get current branch subscription & `read_only` status |
| `PUT` | `/api/v1/subscriptions` | `subscription:manage` | Assign/update branch subscription plan & period |
| `POST` | `/api/v1/subscriptions/payments` | `subscription:manage` | Record manual payment (LKR) & extend active period |
| `PATCH` | `/api/v1/subscriptions/status` | `subscription:manage` | Override subscription status (`active`, `past_due`, `expired`, `cancelled`, `suspended`) |
| `GET` | `/api/v1/approvals` | Bearer JWT | List approval queue (`?state=pending_approval`) |
| `POST` | `/api/v1/approvals` | `journal:write` + Active Sub | Submit draft entry/document to approval queue |
| `POST` | `/api/v1/approvals/{id}/approve` | `journal:approve` + Active Sub | Approve pending request |
| `POST` | `/api/v1/approvals/{id}/reject` | `journal:approve` + Active Sub | Reject pending request with mandatory reason |
| `POST` | `/api/v1/approvals/{id}/post` | `journal:post` + Active Sub | Finalize/post approved request (immutable) |
| `POST` | `/api/v1/approvals/{id}/cancel` | `journal:write` + Active Sub | Cancel non-posted request |
