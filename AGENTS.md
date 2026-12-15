# Agent Instructions

Book-Keeper: multi-tenant SaaS accounting platform (Sri Lanka, LKR, 15% VAT default).

## Commands
| Task | Command |
|------|---------|
| Start Postgres & Redis | `docker compose up -d` |
| Seed database | `cd backend && go run ./cmd/seed` |
| Backend dev | `cd backend && go run ./cmd/server` |
| Backend test | `cd backend && go test -count=1 ./tests/...` |
| Backend vet | `cd backend && go vet ./...` |
| Frontend dev | `cd web && pnpm dev` |
| Frontend type-check | `cd web && pnpm type-check` |

## Stack
- Backend: Go 1.22+, Chi, pgx, sqlc, Goose migrations, shopspring/decimal
- Frontend: Next.js 14, TypeScript, Tailwind, React Query, Zod
- Data: PostgreSQL 15+ (RLS), Redis; deploy with Docker + Nginx on VPS

## External References
| Need | File |
|------|------|
| Architecture rules, Go conventions | `CLAUDE.md` |
| Team workflow & branches | `CONTRIBUTING.md` |
| Backend API & handoff | `docs/dev-docs/README.md`, `backend/README.md`, `backend/DEV_HANDOFF.md` |
| Scope and MVP | `docs/01.Product-Definition/Project-Scope.md`, `docs/05.Development-and-Testing/Development-Plan.md` |
| Roles and permissions | `docs/02.Workflows-and-Design/User-Roles-and-Permissions.md` |
| User journeys | `docs/02.Workflows-and-Design/Golden-Path.md` |
| Pages and navigation | `docs/02.Workflows-and-Design/UI-UX-Design.md` |
| Accounting rules and engine | `docs/04.Development-Contracts/accounting-rules.md`, `docs/03.Architecture/accounting-engine.md` |
| API contract | `docs/04.Development-Contracts/openapi.yaml` |
| Schema | `docs/03.Architecture/DDL/ddl.md`, `docs/03.Architecture/ERD/erd.md` |
| Security and auth | `docs/04.Development-Contracts/security.md`, `docs/04.Development-Contracts/login.md` |
| Data flow | `docs/03.Architecture/DFD/` |

## Key Conventions
- Hierarchy: Firm → Business → Branch. Every table carries `tenant_id`; enforce with RLS.
- Each branch has 4 books: Cash, Sales, Petty Cash, Bank.
- Journal states: Draft → Pending Approval → Approved → Posted → Cancelled. Only Posted affects the GL.
- Posted entries are immutable; correct with reversing entries.
- Every entry must satisfy Σ Dr = Σ Cr (app check plus DB CHECK constraint).
- Money: use decimal types, never float.
- Passwords: bcrypt cost 12, never exposed. JWT RS256, refresh token rotation (30 days).
- Access token lifetime conflicts across docs: 15 min (`Non-Functional-Requirements.md`, `Golden-Path.md`, `system-architecture.md`) vs 24h (`README.md`, `CLAUDE.md`, `login.md`). Use 15 min; confirm with the team.
- Layering: HTTP handler → application → domain → repository.
- Tests: always place backend test files in `backend/tests/` and frontend test files in `web/tests/`, never alongside source files.
- Seeders: always place database seeder entrypoints in `backend/cmd/seed/` (and any static seed data/SQL in `backend/seeds/`), keeping all seeders idempotent.
- Docs: NEVER edit original specification docs under `docs/01.*`–`docs/06.*`; put all new or updated development documentation in `docs/dev-docs/`.
- Gitignore: always update `.gitignore` continuously as you develop whenever new tools, generated files, logs, build artifacts, or local-only folders are introduced.
- Git workflow: for every completed and verified change, commit on a dedicated scoped branch (`feat/*`, `fix/*`, `polish/*`, `chore/*`) branched from `develop` (create the branch if it does not exist), push that branch to `origin`, then merge it into `develop` and push `develop` to `origin`. Never push directly to `main`.
- Frontend Docker rebuild: after every UI change in `web/`, rebuild and restart the `bookkeeper-web` container (`docker compose up -d --build web`) so `localhost:3000` always serves the latest build.
- Goose migrations: require `-- +goose Up`/`-- +goose Down`, and wrap PL/pgSQL `$$ ... $$` blocks in `-- +goose StatementBegin`/`-- +goose StatementEnd`.
- Audit logs: `audit_logs.action` must be uppercase (`CREATE`, `READ`, `UPDATE`, `DELETE`, `SUBMIT`, `APPROVE`, `REJECT`, `POST`, `CANCEL`, `LOGIN`, `LOGOUT`).
- Tenant isolation: never trust client `tenant_id`; read `middleware.FromContext(r.Context())` and wrap queries in `db.WithTenantTx(...)`.
- Router: use Chi (`tech-stack.md`, `backend-structure.md`). The Echo snippets in `CLAUDE.md` are illustrative only.
- Expired branch subscription means read-only access.
- Out of MVP: inventory, tax calculation, bank feeds, mobile apps.
