# Agent Instructions

Book-Keeper: multi-tenant SaaS accounting platform (Sri Lanka, LKR, 15% VAT default).

## Commands
| Task | Command |
|------|---------|
| Start Postgres & Redis | `docker compose up -d` |
| Seed database | `cd backend && go run ./cmd/seed` |
| Run migrations | `cd backend && go run ./cmd/migrate` |
| Backend dev | `cd backend && go run ./cmd/server` |
| Backend test | `cd backend && go test -count=1 ./tests/...` |
| Backend vet | `cd backend && go vet ./...` |
| Frontend dev | `cd web && pnpm dev` |
| Frontend type-check | `cd web && pnpm type-check` |
| Frontend test | `cd web && pnpm test` |
| Frontend build | `cd web && pnpm build` |

## Git Branching and Collaboration
- `develop` is the shared integration branch; never develop directly on it. Protect it against direct pushes and require PRs, one approval, and the `Backend CI` and `Frontend CI` checks. `main` is outside the current workflow.
- Assign each task a clear owner and scope; use one descriptive task branch from the latest `develop` with prefix `feature/*`, `fix/*`, `refactor/*`, `docs/*`, or `test/*`. Avoid duplicate work or shared branches unless coordinated.
- Coordinate changes to shared files, APIs, schemas, migrations, auth, permissions, and common UI; communicate contracts, impacts, blockers, and conflicts to affected developers.
- Before starting and opening a PR, fetch and sync with `develop`; ensure the PR includes relevant updates. Rebase only personal unpublished branches; never rebase or force-push shared branches without agreement, and never use destructive Git commands.
- Resolve conflicts only after understanding both sides; do not blindly accept either side or overwrite others' work. Split independent modules where possible and run relevant tests after resolution.
- Workflow: inspect and preserve the worktree → sync `develop` → branch → implement to project standards → test → conventional commit → push task branch → open a focused PR with a clear title/description → review code, architecture, security, tests, and compatibility → resolve feedback → merge only after approval and passing checks → delete branch.

### Starting and integrating each task
- These rules apply even when only one person is working. Separate branches can diverge and conflict without another contributor pushing.
- Before switching branches, inspect the worktree and check for an unfinished merge, rebase, or cherry-pick. Complete the existing integration before starting another task; never discard changes or abort an operation without authorization. Preserve unfinished work before switching, and obtain explicit authorization before committing or pushing it.
- Start each independent task from freshly fetched `origin/develop`. Do not branch from an old task, backup, or saved-workspace branch, or reuse a branch after its PR has merged. Confirm the latest `origin/develop` is an ancestor of the new task branch (`git merge-base --is-ancestor origin/develop HEAD`). If local `develop` cannot fast-forward, investigate rather than reset it or force the update.
- Check the latest `develop` CI results before starting dependent work. Fix failing migrations, builds, or tests through a focused task branch and PR before building dependent changes on top. Report blockers explicitly.
- Before opening or updating a PR, fetch again. If `develop` advanced, merge `origin/develop` into the task branch, resolve conflicts there after reviewing both implementations, and rerun relevant checks. For published branches, prefer this merge over rewriting history.
- Pushing a task branch does not integrate it into `develop`. Push only the task branch, then open a PR targeting `develop`; never merge into local `develop` and push that as a substitute for a PR. Wait for required checks and approval, and obtain explicit authorization before merging.
- After an authorized PR merge, sync local `develop` with `git pull --ff-only origin develop` and start the next task on a new branch. Verify the integrated application before dependent work.
- Verify GitHub protection or rulesets actually enforce PRs, one approval, and `Backend CI` and `Frontend CI` for `develop`; instructions in this file alone do not enforce them. Report missing protection and do not bypass the workflow while it is absent.

Standard commands (only after preserving unfinished work and completing any in-progress Git operation; commit and push require explicit authorization):
```sh
git status --short --branch
git fetch origin
git checkout develop
git pull --ff-only origin develop
git checkout -b <type>/<task-name>
# Implement changes and run relevant tests
git add <task-files>
git commit -m "<type>: describe the change"
git push -u origin <type>/<task-name>
```
- Use Conventional Commits: `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `style:`, or `chore:` (for example, `feat: add student authentication`).
- After merging, verify the integrated application still works, fix regressions before dependent work, and update relevant development docs.
- AI agents must respect others' work, inspect Git status before edits, and never overwrite or discard changes or resolve ambiguous conflicts unilaterally. Do not commit/push without explicit request or merge without authorization; never commit or push directly to `develop`.
- Keep changes focused; explain before making changes outside the assigned scope.

## Stack
- Backend: Go 1.22+, Chi, pgx, sqlc, Goose migrations, shopspring/decimal
- Frontend: Next.js 14, TypeScript, Tailwind, React Query, Zod
- Data: PostgreSQL 15+ (RLS), Redis; deploy with Docker + Nginx on VPS

## External References
| Need | File |
|------|------|
| Architecture rules, Go conventions | `CLAUDE.md` |
| Local setup and development guide | `CONTRIBUTING.md` |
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
- Journal states: Draft → Pending Approval → Approved → Posted; entries may be cancelled before posting. Only Posted affects the GL.
- Posted entries are immutable; correct with reversing entries.
- Every entry must satisfy Σ Dr = Σ Cr (app check plus DB CHECK constraint).
- Money: use decimal types, never float.
- Passwords: bcrypt cost 12, never exposed. JWT RS256, refresh token rotation (30 days).
- Access token lifetime: use 15 minutes by default, as resolved in `docs/dev-docs/spec-vs-implementation.md`; original specs still contain conflicting 24-hour guidance.
- Layering: HTTP handler → application → domain → repository.
- Tests: always place backend test files in `backend/tests/` and frontend test files in `web/tests/`, never alongside source files.
- Seeders: always place database seeder entrypoints in `backend/cmd/seed/` (and any static seed data/SQL in `backend/seeds/`), keeping all seeders idempotent.
- Docs: NEVER edit original specification docs under `docs/01.*`–`docs/06.*`; put all new or updated development documentation in `docs/dev-docs/`.
- Gitignore: always update `.gitignore` continuously as you develop whenever new tools, generated files, logs, build artifacts, or local-only folders are introduced.
- Git workflow: follow the branching, review, and AI-agent rules in `Git Branching and Collaboration`.
- Frontend Docker rebuild: after every UI change in `web/`, rebuild and restart the `bookkeeper-web` container (`docker compose up -d --build web`) so `localhost:3000` always serves the latest build.
- UI & motion consistency: apply all styling, animation, transition, and dropdown upgrades consistently across both the main workspace (`/`, `app/globals.css`, `components/app-dashboard.tsx`) and the Admin Backoffice (`/admin/*`, `components/ui/primitives.tsx`, `components/ui/custom-select.tsx`, `components/admin/admin-shell.tsx`). Use centralized motion tokens (`--ease-out`, `--duration-*`) and `CustomSelect` instead of native `<select>`.
- Goose migrations: require `-- +goose Up`/`-- +goose Down`, and wrap PL/pgSQL `$$ ... $$` blocks in `-- +goose StatementBegin`/`-- +goose StatementEnd`.
- Audit logs: `audit_logs.action` must be uppercase (`CREATE`, `READ`, `UPDATE`, `DELETE`, `SUBMIT`, `APPROVE`, `REJECT`, `POST`, `CANCEL`, `LOGIN`, `LOGOUT`).
- Tenant isolation: never trust client `tenant_id`; read `middleware.FromContext(r.Context())` and wrap queries in `db.WithTenantTx(...)`.
- Router: use Chi (`tech-stack.md`, `backend-structure.md`). The Echo snippets in `CLAUDE.md` are illustrative only.
- Expired branch subscription means read-only access.
- Out of MVP: inventory, tax calculation, bank feeds, mobile apps.

### Resolving Documentation Conflicts and Gaps
- Treat documentation as guidance, not an unquestionable implementation script. Verify relevant product rules, accounting and security invariants, API/schema contracts, code, and tests before deciding what applies.
- When sources conflict, identify the mismatch and impact; do not silently choose one. Ask before implementing material product, financial, security, or compatibility decisions. For low-risk details, choose the simplest safe option and record the rationale and any remaining gap in `docs/dev-docs/spec-vs-implementation.md` or the relevant active development doc.
- Keep original specification docs under `docs/01.*`–`docs/06.*` unchanged unless explicitly asked; make active development guidance reflect the chosen behavior so teams do not follow contradictory instructions.
- Validate implemented behavior with focused tests and update directly related active documentation.

## Scalability & Modularity Rules
- **Frontend App Router first:** Add new screens as dedicated App Router routes under `web/app/(auth)/`, `web/app/(dashboard)/`, or `web/app/admin/*` using shared shells (`DashboardShell`, `AdminShell`). Never add new views or `activePage` branches to `web/components/app-dashboard.tsx`.
- **Frontend data, forms & tables:** Use TanStack Query hooks in `web/hooks/use-*-queries.ts` (never raw `useEffect` + `fetch`), modular API files in `web/lib/api/{auth,admin,workspace,http,tokens,types}.ts` (with `authScope` single-flight `401` refresh), `react-hook-form` + Zod schemas in `web/lib/validation/schemas.ts`, and `<DataTable />` (`web/components/ui/data-table.tsx`).
- **Frontend styling:** Use Tailwind CSS and shared primitives in `web/components/ui/primitives.tsx` (`Card`, `Button`, `Input`, `StatusBadge`, `PageHeader`, `EmptyState`). Avoid adding inline `style={{}}` objects or growing `web/app/globals.css`.
- **Backend layering & pagination:** Never embed raw SQL in HTTP handlers; always route `handler → service → repository → models`. All list endpoints must accept `limit`, `offset`, `search`, and `status` via `models.ParsePageParams`, return `models.PageMeta`, and use grouped CTEs/joins instead of per-row correlated subqueries.
- **Backend storage, migrations & protection:** Persist uploads through `internal/storage` (`ReceiptStore`), never direct `os.Create` in handlers. Keep migrations advisory-locked (`database.RunMigrations`), and support `AUTO_MIGRATE=false` with `go run ./cmd/migrate` for multi-replica deployments. Rate-limit public auth routes (`middleware.RateLimit`) and cache hot subscription checks (`middleware.CachedSubscriptionChecker`).
- **Docker restart after changes:** After making backend, frontend, or database migration changes, restart and rebuild the local stack by default using `docker compose --profile full up -d --build` from the repository root (`Book-Keeper-Workspace`) and verify services are healthy with `docker compose --profile full ps`.
