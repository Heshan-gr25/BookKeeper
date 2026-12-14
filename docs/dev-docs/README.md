# Book-Keeper — Living Development Documentation (`docs/dev-docs/`)

> **Rule:** Never edit the original specification documents under `docs/01.Product-Definition/` through `docs/06.Operations/`. All implementation notes, endpoint references, migration guides, and developer handoffs live in this folder.

## Index

| Document | Purpose |
|---|---|
| [backend-platform-modules.md](backend-platform-modules.md) | Living reference for Backend Dev 1's 7 implemented modules (33 endpoints, migrations `001`–`006`, RBAC & RLS) |
| [spec-vs-implementation.md](spec-vs-implementation.md) | Side-by-side comparison of original specs (`docs/01.*`–`06.*`) vs. implemented MVP, marking every change & conflict resolved |
| [frontend-api-integration.md](frontend-api-integration.md) | Exact JSON request/response payloads, JWT refresh flow, and HTTP status handling (`401`/`402`/`403`/`409`/`429`) for Kavishaka & Shehan |
| [local-testing-runbook.md](local-testing-runbook.md) | Local Docker/test commands and a 5-minute end-to-end `curl` smoke-test script for all 7 platform modules |
| [../../backend/DEV_HANDOFF.md](../../backend/DEV_HANDOFF.md) | Quick-start copy-paste guide for Backend Dev 2 (Heshan) |
| [../../CONTRIBUTING.md](../../CONTRIBUTING.md) | 4-developer Git branching workflow & PR rules |
