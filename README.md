# Book-Keeper

A clean, secure multi-tenant SaaS accounting platform built with Go and PostgreSQL.

## Status

Active MVP development:
- **Phase 1 (Auth, RS256 JWT, RBAC, Multi-Tenancy):** Implemented in `backend/`
- **Local Dev Environment:** `docker-compose.yml` (PostgreSQL 15 + Redis 7), `backend/` (Go + Chi), `web/` (Next.js 14 + Tailwind)
- **Team Workflow:** [CONTRIBUTING.md](CONTRIBUTING.md)

## Key Features

- Multi-tenant design with tenant_id isolation and PostgreSQL Row-Level Security
- Four books of accounting: Cash, Sales, Petty Cash, Bank
- Journal Entry state machine: Draft → Pending Approval → Approved → Posted → Cancelled
- Sri Lankan Rupee (LKR) base currency with 15% VAT rate default
- bcrypt password hashing (cost factor 12)
- RS256 JWT authentication (15m access, 30d rotating refresh tokens)

## Documentation

| Document | Description |
|----------|-------------|
| [CLAUDE.md](CLAUDE.md) | Development guide with clean architecture principles |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 4-developer Git branching workflow & local setup |
| [backend/README.md](backend/README.md) | Backend API endpoints & local run instructions |
| [CHANGELOG.md](CHANGELOG.md) | Version history |
| [docs/BRANCH_UI_POLISH.md](docs/BRANCH_UI_POLISH.md) | Dashboard and branch workspace UI polish |
| [docs/06.Operations/subscription-lifecycle.md](docs/06.Operations/subscription-lifecycle.md) | Billing models, plan tiers, dunning strategy |
| [docs/06.Operations/audit-trail-design.md](docs/06.Operations/audit-trail-design.md) | Audit schema, policies, security controls |
| [docs/06.Operations/backup-recovery.md](docs/06.Operations/backup-recovery.md) | Backup strategy, DR scenarios, RTO/RPO objectives |
| [docs/decisions/ADR-001-exmaple.md](docs/decisions/ADR-001-exmaple.md) | Architecture Decision Record template |

## Development

Follow the guidelines in [CLAUDE.md](CLAUDE.md) for:
- Clean architecture layering (HTTP → Application → Domain → Repository)
- Go naming conventions and function design
- Security best practices
- Testing strategy

### Frontend preview

The Next.js frontend includes a role-preview sign-in screen and responsive, role-aware workspaces. Local preview workflows cover accounting books, journal approvals, invoices and payments, customer/supplier records, bank statement matching, petty cash, organization and user management, subscriptions, audit history, month-end close, reports, and CSV import/export. Preview changes stay in browser memory and reset when switching roles or signing out.

Authentication and the Go API are not connected: sign-in fields are disabled, role switching is preview-only, and all figures and permissions are illustrative. No preview transaction is persisted, posted to a ledger, or enforced as production authorization.

```powershell
cd web
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Open `http://localhost:3000` to choose a role preview. Preview entries are not posted to an accounting ledger or saved to a server.

### Static hosting on cPanel

The frontend is configured for a static export. From `web`, run:

```powershell
npm run build
```

Next.js writes the deployable site to `web/out`. Upload the **contents** of that folder to the cPanel document root (commonly `public_html`). The current frontend is a browser-only preview; its sample data does not require the Go API, but it is not persisted between sessions.
