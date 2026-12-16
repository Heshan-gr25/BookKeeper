# Team Workflow & Local Development Guide

Book-Keeper is developed by 4 engineers (2 Frontend, 2 Backend).

## Branch Strategy and Collaboration

```
develop
├── feature/<task-name>
├── fix/<task-name>
├── refactor/<task-name>
├── docs/<task-name>
└── test/<task-name>
```

### Rules
1. Assign each task a clear owner and scope; use a separate short-lived branch from the latest `develop`.
2. Do not develop directly on `develop`; send all changes through a focused pull request targeting `develop`.
3. Coordinate changes to shared files, APIs, schemas, migrations, authentication, permissions, and common UI with affected developers.
4. Fetch and incorporate relevant `develop` changes before opening a pull request. Rebase only personal unpublished branches; do not rebase or force-push shared branches without agreement.
5. Understand both sides before resolving conflicts; do not blindly accept one side. Run relevant tests after conflict resolution.
6. Pull requests need a clear title and description. Review code quality, architecture, security, tests, and compatibility; resolve feedback before merging.
7. Merge only with at least one approval and successful required checks. Verify the integrated application after merging, then delete the task branch.
8. `main` is outside the current development workflow.

### CI and Branch Protection

[`ci.yml`](.github/workflows/ci.yml) runs for pull requests targeting `develop` and pushes to `develop` or task branches. It runs:

- Backend: Go tests with a PostgreSQL 15 service, `go vet`, and server build.
- Frontend: frozen pnpm install, tests, type-check, Biome lint, and production build.

Biome formatting is configured for local use, but is not a required CI check because the current codebase does not pass a non-mutating format check. Normalize formatting separately before making that check blocking.

The repository currently has no `develop` branch protection rules or rulesets. Configure these manually in GitHub repository settings: require a pull request, at least one approval, and the `Backend CI` and `Frontend CI` job checks as displayed by Actions; require branches to be up to date; block direct pushes, force pushes, and branch deletion; do not allow bypasses. Keep `main` outside the ruleset for this phase.

## Quick Start

1. Copy environment templates:
   - Root: `.env.example` → `.env`
   - Backend: `backend/.env.example` → `backend/.env`
   - Frontend: `web/.env.example` → `web/.env.local`

2. Start PostgreSQL & Redis:
   ```bash
   docker compose up -d
   ```

3. Run the Go backend (Terminal 1):
   ```bash
   cd backend
   go run ./cmd/server
   ```
   Health check: `http://localhost:8080/health`

4. Run the Next.js frontend (Terminal 2):
   ```bash
   cd web
   pnpm install
   pnpm dev
   ```
   App URL: `http://localhost:3000`
