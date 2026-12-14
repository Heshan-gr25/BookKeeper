# Book-Keeper Backend — Developer Handoff Guide (Phase 1 → Phase 2)

This guide explains what is already built in `backend/` (Phase 1: Auth, RS256 JWT, RBAC, and Multi-Tenancy) and how to build new modules on top of it without duplicating work.

---

## 1. Pull the Latest Code & Run Locally

```bash
# 1. Pull Phase 1 from develop into your branch
git fetch origin
git checkout backend/dev2-accounting-engine
git merge origin/develop

# 2. Start PostgreSQL 15 & Redis 7
docker compose up -d

# 3. Start the Go API (auto-applies all SQL migrations on startup)
cd backend
go run ./cmd/server
```

- Health check: `GET http://localhost:8080/api/v1/health`
- Run all unit tests: `cd backend && go test -v ./...`

---

## 2. Where Everything Lives (`backend/`)

```
backend/
├── cmd/server/main.go                    # App entry point, DB connect, auto-migrations, DI wiring
├── internal/
│   ├── config/config.go                  # Env loader (PORT, DATABASE_URL, JWT TTLs, CORS)
│   ├── database/
│   │   ├── connection.go                 # pgxpool + RunMigrations() + WithTenantTx() for RLS
│   │   └── migrations/
│   │       ├── 001_init_auth_and_tenants.sql  # tenants, users, refresh_tokens + RLS
│   │       └── 002_auth_hardening.sql         # login lockout + password_reset_tokens + RLS
│   ├── models/auth.go                    # Tenant, User, 7 Role constants, Permission matrix, CanManageRole()
│   ├── utils/
│   │   ├── password.go                   # bcrypt (cost 12) + password strength/72-byte check
│   │   └── jwt.go                        # RS256 JWT sign/verify + opaque SHA-256 refresh tokens
│   ├── middleware/
│   │   ├── auth.go                       # Authenticate(jwtMgr) + FromContext(ctx)
│   │   └── rbac.go                       # RequireRoles(...) + RequirePermission(perm)
│   ├── repository/auth_repo.go           # SQL queries + 409 Conflict mapping
│   ├── service/auth_service.go           # Auth, tenant hierarchy, lockout & password reset logic
│   └── api/
│       ├── router.go                     # Chi router + middleware + route registration
│       └── handler/auth_handler.go       # HTTP handlers + 1 MiB JSON body limit
└── README.md                             # Endpoint reference table
```

---

## 3. How to Build Your Module on Top of Phase 1

### A. Add Database Tables (Auto-Migrated)
Drop your SQL file into `backend/internal/database/migrations/`:
- **Backend Dev 2 migration numbers:** `003_accounting_engine.sql`, `006_invoicing.sql`, `007_reports.sql`
- **Backend Dev 1 migration numbers:** `001`, `002`, `004_audit_logs.sql`, `005_subscriptions.sql`

Use `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` so migrations stay idempotent on restart. Every business table **must** include `tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE` and enable Row-Level Security (copy the policy pattern from `001_init_auth_and_tenants.sql`).

### B. Protect Routes with Auth + RBAC (`internal/api/router.go`)
Add your handler to `api.Dependencies`, wire it in `cmd/server/main.go`, and mount it inside the authenticated group in `router.go`:

```go
r.Group(func(r chi.Router) {
    r.Use(middleware.Authenticate(deps.JWTManager))

    r.With(middleware.RequirePermission(models.PermJournalWrite)).
        Post("/journals", deps.JournalHandler.Create)

    r.With(middleware.RequirePermission(models.PermJournalPost)).
        Post("/journals/{id}/post", deps.JournalHandler.Post)
})
```

### C. Read Trusted User & Tenant in Your Handler
**Never trust `tenant_id` or `user_id` from the request body.** Always pull them from the verified JWT context:

```go
ac, ok := middleware.FromContext(r.Context())
if !ok {
    writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
    return
}
// Use ac.TenantID, ac.UserID, ac.Role
```

### D. Run Tenant-Isolated Database Queries
Wrap DB queries/writes in `db.WithTenantTx` so PostgreSQL sets `app.tenant_id` for Row-Level Security automatically:

```go
err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
    _, err := tx.Exec(ctx, `INSERT INTO accounts (tenant_id, ...) VALUES ($1, ...)`, tenantID, ...)
    return err
})
```

---

## 4. Available Roles & Permission Constants (`internal/models/auth.go`)

| Role | Key Permissions |
|---|---|
| `product_owner` | `firms:manage`, `businesses:manage`, `branches:manage`, `users:manage`, `reports:view`, `audit:view`, `settings:manage`, `subscription:manage` |
| `firm_admin` | `businesses:manage`, `branches:manage`, `users:manage`, `journal:approve`, `reports:view`, `audit:view`, `subscription:manage` |
| `branch_admin` | `users:manage`, `journal:write`, `journal:approve`, `journal:post`, `cashbook:write`, `sales:write`, `bank:reconcile`, `pettycash:manage`, `reports:view`, `audit:view`, `settings:manage` |
| `accountant` | `journal:write`, `journal:approve`, `cashbook:write`, `sales:write`, `bank:reconcile`, `pettycash:manage`, `reports:view`, `audit:view` *(cannot `journal:post`)* |
| `cashier` | `cashbook:write` |
| `salesperson` | `sales:write` |
| `viewer` | `reports:view`, `audit:view` |

---

## 5. Quick Test with `curl`

### 1. Register a Firm + Admin
```bash
curl -X POST http://localhost:8080/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "company_name": "Acme Lanka Pvt Ltd",
    "domain": "acme",
    "email": "admin@acme.lk",
    "password": "BookKeeper#2026"
  }'
```

### 2. Call a Protected Route (`/api/v1/auth/me`)
```bash
curl http://localhost:8080/api/v1/auth/me \
  -H "Authorization: Bearer <ACCESS_TOKEN_FROM_STEP_1>"
```

### 3. Create a Child Branch
```bash
curl -X POST http://localhost:8080/api/v1/tenants \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"type": "branch", "name": "Colombo Main Branch"}'
```

---

## 6. Key Engineering Rules
- **Money:** Always use `shopspring/decimal` (never `float64`).
- **Double-Entry:** Enforce `SUM(debits) = SUM(credits)` in both Go service logic and PostgreSQL `CHECK` constraints.
- **Git:** Never push to `main` or `develop`. Push to your branch and open a PR into `develop`.
