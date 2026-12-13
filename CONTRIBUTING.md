# Team Workflow & Local Development Guide

Book-Keeper is developed by 4 engineers (2 Frontend, 2 Backend).

## Branch Strategy

```
main                             # Production-ready releases (protected)
 └── develop                     # Shared integration branch (PR target)
      ├── backend/dev1-auth-and-tenants
      ├── backend/dev2-accounting-engine
      ├── frontend/dev1-auth-and-shell
      └── frontend/dev2-accounting-ui
```

### Rules
1. Never push directly to `main` or `develop`.
2. Branch new feature work from `develop`:
   - Backend: `backend/<feature-name>`
   - Frontend: `frontend/<feature-name>`
3. Open a Pull Request into `develop` once tests and linters pass.
4. Keep `develop` synced into your branch daily: `git fetch origin && git rebase origin/develop`.
5. Keep API changes aligned with `docs/04.Development-Contracts/openapi.yaml` so frontend and backend stay in sync.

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
