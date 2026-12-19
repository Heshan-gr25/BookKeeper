# Local Testing & Demo Smoke-Test Runbook

**Audience:** All 4 developers (Sahan, Heshan, Kavishaka, Shehan)

---

## 1. Automated Verification (No Docker Required)

Run these before every Pull Request:

```powershell
# Backend static checks, unit tests (backend/tests/), and compile check
cd backend
go vet ./...
go test -v -count=1 ./tests/...
go build ./cmd/server

# Frontend TypeScript check
cd ..\web
pnpm install
pnpm type-check
```

---

## 2. Boot Full Local Stack (Requires Docker Desktop)

```powershell
# 1. If no repository-root .env exists, copy .env.example to .env.
#    Never overwrite an existing .env. Use development-only values.
#    Compose requires POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_DB explicitly.
# 2. Start local PostgreSQL 15 & Redis 7
docker compose --profile local-db up -d
docker compose ps

# 3. Set these in this PowerShell session using local development values.
$env:MIGRATION_DATABASE_URL = "<local PostgreSQL owner DSN>"
$env:RUNTIME_DB_PASSWORD = "<local development runtime password>"
# Provision the runtime role using the privileged owner DSN.
psql $env:MIGRATION_DATABASE_URL -v ON_ERROR_STOP=1 -f backend\database\local\provision-runtime-role.sql

$env:DATABASE_URL = "<local bookkeeper_app runtime DSN>"
# 4. Start Goose migrations separately (recommended for production)
cd backend
$env:AUTO_MIGRATE = "false"
go run ./cmd/migrate
$env:TEST_DATABASE_URL = $env:MIGRATION_DATABASE_URL
$env:TEST_RUNTIME_DATABASE_URL = $env:DATABASE_URL
go test ./tests/repository -run TestRuntimeRolePrivileges -count=1 -v

# 5. Start Go API with the runtime database URL
go run ./cmd/server

# 6. In a second terminal, start Next.js frontend
cd ..\web
pnpm dev
```

### Run the backend through Docker Compose

Compose does not supply database URLs by default. For local-only Compose, use
the ignored repository-root `.env` file with explicit development values that
match your local PostgreSQL configuration:

```dotenv
APP_ENV=development
DATABASE_URL=<local-development-runtime-url>
MIGRATION_DATABASE_URL=<local-development-migration-url>
```

Use `bookkeeper_app` in the runtime URL and the local PostgreSQL owner in the
migration URL. Both URLs must point to the same local database. Keep `.env`
local, use development-only credentials, and do not overwrite an existing
`.env` or commit credentials. Provision the runtime password from
`RUNTIME_DB_PASSWORD`; this environment variable is required and is not read
from SQL or Compose.

Then start the backend and its local dependencies:

```powershell
docker compose --profile local-db --profile full up -d backend
```

Production must explicitly provide `APP_ENV=production`, `DATABASE_URL`, and
`MIGRATION_DATABASE_URL`. `NEON_DATABASE_URL` may be used as an externally
provided runtime URL fallback, but it never supplies the migration URL.

Database connection split:

- `DATABASE_URL` is used only by API runtime queries.
- `MIGRATION_DATABASE_URL` is used by Goose, automatic migrations, and local seed
  data.
- Direct local development may omit `MIGRATION_DATABASE_URL`; config falls back
  to `DATABASE_URL` only when `APP_ENV=development`. The Compose backend requires
  both URLs to be supplied explicitly, including for development.
- Production must set both URLs and keep `AUTO_MIGRATE=true` on only when they
  differ. The supported production deployment uses `AUTO_MIGRATE=false`, runs
  `go run ./cmd/migrate` first, and then starts the API.
- The runtime role must be provisioned before migration 017. That migration
  grants schema usage, CRUD on existing public tables, and sequence access; its
  default privileges cover later public tables and sequences created by the
  migration owner. The runtime role must not own tables, create schema objects,
  or create roles.
- Run the role integration test with separate owner and runtime connections:

  ```powershell
  cd backend
  $env:TEST_DATABASE_URL = $env:MIGRATION_DATABASE_URL
  $env:TEST_RUNTIME_DATABASE_URL = $env:DATABASE_URL
  go test ./tests/repository -run TestRuntimeRolePrivileges -count=1 -v
  ```

  This test verifies the connected role attributes, table ownership, existing
  CRUD/sequence grants, and default grants for future objects. When either test
  DSN is absent, Go reports the integration test as skipped; a skipped test is
  not validation of the runtime role.

- Backend health: `http://localhost:8080/api/v1/health`
- Frontend app: `http://localhost:3000`

### Use Neon instead of local PostgreSQL

Set `NEON_DATABASE_URL` to the pooled runtime URL and `MIGRATION_DATABASE_URL`
to the direct, non-pooled Neon URL in the repository root `.env`. Session-level
migration advisory locks require a direct connection; Neon’s pooled endpoint can
leave a lock on a pooled server session.

Run migrations with the direct URL before starting the API:

```powershell
cd backend
go run ./cmd/migrate
cd ..
$env:AUTO_MIGRATE = "false"
docker compose --profile full up -d --build
```

Compose forwards `AUTO_MIGRATE` to the backend. Redis remains local; the
PostgreSQL container is not started.

---

## 3. 5-Minute End-to-End Smoke Test (`curl` / PowerShell)

### Step 1 — Register a Firm + Admin
```bash
curl -s -X POST http://localhost:8080/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"company_name":"Acme Lanka","domain":"acme","email":"admin@acme.lk","password":"BookKeeper#2026"}'
```
Copy `access_token` as `ADMIN_TOKEN`.

### Step 2 — Create a Child Branch
```bash
curl -s -X POST http://localhost:8080/api/v1/tenants \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"branch","name":"Colombo Main Branch"}'
```
Copy the returned branch `id` as `BRANCH_ID`.

### Step 3 — Create a Branch Admin & Accountant
```bash
curl -s -X POST http://localhost:8080/api/v1/users \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"branchadmin@acme.lk\",\"password\":\"BookKeeper#2026\",\"role\":\"branch_admin\",\"tenant_id\":\"$BRANCH_ID\"}"

curl -s -X POST http://localhost:8080/api/v1/users \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"accountant@acme.lk\",\"password\":\"BookKeeper#2026\",\"role\":\"accountant\",\"tenant_id\":\"$BRANCH_ID\"}"
```

### Step 4 — Verify Branch User Login (Recursive Hierarchy Lookup)
```bash
curl -s -X POST http://localhost:8080/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"tenant_domain":"acme","email":"accountant@acme.lk","password":"BookKeeper#2026"}'
```
Copy `access_token` as `ACC_TOKEN`.

### Step 5 — Test Approval Workflow & RBAC (`accountant` submits, `branch_admin` approves & posts)
```bash
# Accountant submits an approval request
curl -s -X POST http://localhost:8080/api/v1/approvals \
  -H "Authorization: Bearer $ACC_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"entity_type":"journal_entry","entity_id":"11111111-1111-1111-1111-111111111111","summary":"Office Rent","amount_lkr":"50000.00"}'
```
- Trying to self-approve with `ACC_TOKEN` → expect **`403 Forbidden`** (`submitter cannot approve their own request`).
- Trying to post with `ACC_TOKEN` → expect **`403 Forbidden`** (`missing required permission: journal:post`).
- Logging in as `branchadmin@acme.lk` → `POST /api/v1/approvals/{id}/approve` → `POST /api/v1/approvals/{id}/post` → expect **`200 OK`**.

### Step 6 — Test Audit Logs & CSV Export
```bash
curl -s http://localhost:8080/api/v1/audit-logs \
  -H "Authorization: Bearer $ADMIN_TOKEN"

curl -s "http://localhost:8080/api/v1/audit-logs?format=csv" \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

### Step 7 — Test Read-Only Lockout on Expired Subscription (`402`)
```bash
# Set branch subscription to expired
curl -s -X PUT http://localhost:8080/api/v1/subscriptions \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"tenant_id\":\"$BRANCH_ID\",\"plan\":\"starter\",\"status\":\"expired\"}"

# GET still succeeds (200 OK - read-only mode)
curl -i http://localhost:8080/api/v1/approvals -H "Authorization: Bearer $ACC_TOKEN"

# POST returns 402 Payment Required
curl -i -X POST http://localhost:8080/api/v1/approvals \
  -H "Authorization: Bearer $ACC_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"entity_type":"journal_entry","entity_id":"22222222-2222-2222-2222-222222222222","summary":"Blocked","amount_lkr":"100.00"}'
```
