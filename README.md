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
