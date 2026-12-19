# Authentication and Workflow Alignment Design

## Intent

Bring Authentication, RBAC, User Management, Company & Branch Management, Approval Workflow, Audit Logs, and Subscriptions into consistent, end-to-end workflows across the Go API and Next.js frontend. Prevent the UI, backend, and development contracts from describing different permissions or transaction states.

## Goals

- Enforce one agreed role matrix and valid Firm → Business → Branch relationships on the server.
- Ensure changes to user, role, or tenant access take effect for existing sessions.
- Make journal approval and posting operate on the journal entry that determines ledger state.
- Make critical audit events reliable and visible to authorized users.
- Enforce documented plan feature entitlements and make read-only subscription state understandable in the UI.
- Replace local-only interactions in the in-scope workflows with API-backed operations and surface API errors accurately.
- Align active development documentation without editing frozen specification documents under `docs/01.*`–`docs/06.*`.

## Non-goals

- Implement unrelated accounting CRUD, payment-gateway billing, automated renewal/dunning, or email delivery.
- Build metered billing quotas, usage alerts, or a new multi-tenant membership-selection workflow.
- Change posted-entry immutability or permit edits to posted ledger entries.
- Replace the existing Go, Chi, PostgreSQL, Next.js, or React Query stack.

## Approaches

1. **Phased end-to-end alignment (selected).** First correct backend authorization, tenant hierarchy, session revocation, approval/ledger consistency, and audit reliability. Then wire the in-scope frontend workflows to the APIs, expose subscription read-only/entitlement states, and align development docs. This closes the whole workflow without leaving the UI to imply that incomplete backend behavior is production-ready.
2. **Backend first.** Correct server-side controls and defer UI/API integration. This is narrower initially, but users would continue to see preview-only actions and opaque failures.
3. **Critical fixes only.** Fix approval/ledger divergence, hierarchy validation, and stale access after account changes. This is fastest but leaves audit, subscription, and frontend gaps unresolved.

The selected approach follows the requested end-to-end scope. A backend-only or critical-only pass would not resolve the visible frontend/backend workflow conflicts.

## Policy decisions

- Use the detailed User Roles and Permissions matrix as the RBAC baseline: accountants do not post; firm admins and branch admins receive the matrix's stated create/post permissions.
- Apply the newer development decision for separation of duties: a submitter cannot approve their own request, except a firm admin or product owner.
- Keep access-token lifetime at 15 minutes, as recorded in `spec-vs-implementation.md`.
- Follow the login security contract for browser storage: access tokens remain in memory and refresh tokens are held in HttpOnly cookies, not browser storage or JSON response bodies.

## Design

### Phase 1: Backend correctness and enforcement

- Make tenant creation validate both actor capability and parent/child type. The supported hierarchy is firm → business → branch; product-owner firm onboarding remains on the existing dedicated route.
- Keep RBAC checks on the API. Align the role-permission map with the selected matrix and enforce the self-approval rule on every journal approval path.
- Use journal entries as the source of truth for journal workflow state. Approval queue operations for journal entries must update the journal state and queue representation consistently; posting must not report success unless the journal reaches `posted`. Unsupported approval entity types must not be presented as completed accounting workflows until they are connected to their persisted entities.
- Invalidate or reject existing access sessions after a user is deactivated, a role changes, or an applicable tenant is deactivated/suspended. Enforce `must_change_password` on protected routes, allowing only the required authentication/profile/password/session endpoints until the password is changed.
- Preserve tenant context from authenticated middleware for all tenant-scoped writes.
- Make critical audit events reliable for successful security, user/tenant administration, subscription, and journal state changes. A failed critical audit write must not be silently treated as success. Record explicit logout events as well as existing logout-all events.
- Add subscription-plan entitlement checks for documented plan features currently represented in the lifecycle contract, including approval workflow availability. Retain the current status/period read-only rule and keep billing-management endpoints available for renewal and payment review.

### Phase 2: Frontend workflow completion

- Keep the existing API modules and TanStack Query conventions. Add live mutations and invalidation for in-scope tenant/user management, journal approvals, and subscription actions where the current UI is preview-only.
- Place new workflow screens in dedicated App Router routes and shared shells; do not add more `activePage` branches to `app-dashboard.tsx`.
- Implement the agreed token contract across workspace and admin scopes, including distinct HttpOnly refresh cookies, scope-specific `X-Auth-Scope` selection, credentialed refresh requests, and in-memory access-token handling. The scope hint selects a cookie only; authorization continues to use the verified token identity.
- Handle 401, 402, and 403 distinctly. Show read-only/feature-unavailable state, disable affected writes, and display request failures instead of silently turning them into empty datasets.
- Ensure audit-log calls use the correct workspace/admin authentication scope. CSV export remains tenant-authorized.
- Keep any explicitly local demo/preview interactions clearly labeled and separate from live workflow actions.

### Phase 3: Contract and documentation alignment

- Update only development documentation under `docs/dev-docs/` to publish the authoritative role matrix, approval source of truth, token-storage behavior, audit guarantees, and subscription-entitlement rules.
- Update the implementation/deviation log to distinguish intentional deviations from active mismatches. Do not edit frozen specification documents.

## Constraints and validation

- Backend changes follow handler → service → repository layering; tests belong in `backend/tests/`.
- Frontend changes use API modules, React Query, Zod/form patterns, and shared UI primitives; tests belong in `web/tests/`.
- Use decimal types for monetary values and existing audit action casing.
- After any `web/` UI changes, rebuild and restart the `bookkeeper-web` container with `docker compose up -d --build web`.
- Validate targeted backend tests and frontend type-check/tests, then run relevant broader checks if targeted results reveal regressions.

## Remaining implementation choices

- The builder should choose the smallest safe session-invalidation mechanism compatible with the existing JWT/session model and document any bounded propagation delay.
- The builder should preserve existing API response compatibility where feasible; any unavoidable auth-contract break must be updated atomically in backend and frontend callers.
- For journal approvals, preserve generic approval records only where they can be transactionally linked to a real persisted entity; do not invent posting effects for unsupported entity types.
