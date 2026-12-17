# Daily Cash Opening Implementation Plan

> Superseded for daily drawer behavior by [Daily drawer opening correction](daily-drawer-opening.md): the owner clarified that the varying starting amount is existing business cash, requires no routine approval, and supplies the day's operational drawer opening. Retain this document as implementation history.

> **For agentic workers:** Execute this plan task by task using executing-plans. The owner requested planning followed by development in this session.

**Goal:** Let staff enter a varying physical cash amount at the start of every day and retain an audited, reviewed opening record.

**Architecture:** Add a branch-wide opening record alongside the existing branch-wide daily close. Keep the physical count separate from the posted ledger balance: opening counts never create money, reset account opening balances, or post journals. Existing day-end expected cash stays ledger-derived; display the day's physical opening count alongside it.

**Tech Stack:** Go/Chi/pgx/decimal, PostgreSQL RLS/Goose, Next.js/TanStack Query/react-hook-form/Zod/shared primitives.

**Spec:** Owner confirmed on 2026-12-17: a varying cash amount is entered each day. This document records the implementation contract.

## Global Constraints

- One record per authenticated branch tenant and Sri Lanka business date, matching existing daily-close scope. Multiple drawers are out of scope.
- Read the ledger opening from initial cash balances plus posted movements before that date across all books; reuse existing cash-account identification for compatibility. Explicit control-account mapping remains an existing remediation item.
- Zero is valid. Reject negatives, unsupported precision, overflow, malformed dates, future dates, and blank counts. Dates default in Asia/Colombo.
- A matching count is confirmed. Any difference requires a note and manager review. Approval acknowledges the discrepancy without adjusting the ledger; no self-approval.
- Rejected records may be recounted. Confirmed records are immutable. Reject duplicate submissions and changes after day close; do not require openings for legacy day closes.
- Use tenant transactions, strict RLS, actor attribution, atomic uppercase audit events, and existing subscription read-only middleware.
- Keep original specification docs unchanged. Backend tests go under backend/tests; frontend tests under web/tests. No commits/push/merge without authorization.

## Review Focus

1. Concurrent submissions: exactly one opening per date; no duplicate audit event.
2. Cross-tenant IDs: cannot read, approve, reject, or overwrite another branch's opening.
3. Exact cents and zero: no floating point or silent rounding in opening calculations.
4. Physical count differs from ledger: neither opening nor manager approval changes posted journals or account balances.
5. Existing day close and late start: prevent recording after a completed/pending close; show that a late count must represent start-of-day cash, not the current drawer total.

## Task 1: Opening contract and validation

Files: models/daily_cash_opening.go, service/daily_cash_opening.go, tests/models/daily_cash_opening_test.go.

- [x] Add DailyCashOpening, DailyCashOpeningSummary and input structs; decimal/date validation and Sri Lanka date helper.
- [x] Tests: zero accepted; 0.01 preserved; negative, blank, 1.001, exponent input, overflow, invalid/future dates rejected.
- [x] Implement service methods for summary, submit and manager review with typed invalid-input/conflict errors.

## Task 2: Persistence and API

Files: migrations/042_daily_cash_openings.sql, repository/daily_cash_opening_repo.go, api/handler/daily_cash_opening_handler.go, api/router.go, tests/repository/daily_cash_opening_test.go, tests/api/router_test.go.

- [x] Create opening table, tenant/date uniqueness, state/variance checks, immutable confirmed records, strict tenant RLS and runtime grants.
- [x] Decimal SQL for expected opening, daily movement context; no changes to ledger or existing account opening balances.
- [x] GET /daily-opening?date=YYYY-MM-DD, POST /daily-opening, POST /daily-opening/{id}/approve and /reject. Same read/write/review permissions as daily-close. Permission-checked review; audit every transition atomically.
- [x] Tests: carry-forward and other-book movements, historical/future/draft exclusion, discrepancy workflow, duplicate/concurrent submission, self/cross-tenant review denial, rollback on audit failure, closed-day rejection, unchanged ledger.

## Task 3: Workspace UI

Files: lib/api/workspace.ts, hooks/use-daily-opening-queries.ts, lib/validation/schemas.ts, components/branch/daily-cash-opening.tsx, app/(dashboard)/daily-close/page.tsx, tests/daily-cash-opening.test.ts.

- [x] Add typed API functions and tenant/date scoped Query hooks with invalidation.
- [x] Add Zod schema and react-hook-form start-day form with date, varying amount, note, expected balance and variance.
- [x] Integrate shared opening panel in existing daily-close route, accessible from main dashboard with Start day link. No new app-dashboard views or CSS; use shared primitives and motion tokens.
- [x] Render saved record and review actions, rejection/recount, loading/error states, read-only subscription state. Warn that this records morning cash and does not reconcile funding or withdrawals.
- [x] Tests: schema amounts, Sri Lanka date boundary, exact-cent differences and authenticated API requests. Tenant/date query keys and count states verified in code review.

## Task 4: Verify and document

- [x] Backend tests on isolated PostgreSQL (owner + runtime role) and go vet.
- [x] Frontend tests, type-check, lint and build.
- [x] Rebuild full Docker stack, verify healthy API and web, and record any limitation.
- [x] Review complete diff for permissions, tenant leakage, money precision, atomicity and compatibility. Update this checklist and development guidance with outcomes.

## Execution notes

- Policy edit from docs/optional-pr-approval is preserved in a named git stash; this feature starts from freshly fetched origin/develop, whose latest CI passed.
- Work uses a dedicated feature branch in the existing checkout to preserve installed tooling; no additional worktree was created.
- Daily counts describe observed cash. Existing initial account balance dating, explicit cash-account mapping and legacy floating-point close calculations remain separately documented remediation; this feature's new calculations use decimal strings end to end.
- Ruling: grant the restricted runtime role only when it exists, retaining strict RLS. The existing development database has no bookkeeper_app role despite recorded older migrations; requiring that role again broke local startup. CI still verifies actual reads/writes and tenant isolation with bookkeeper_app. This migration does not provision credentials or alter existing roles.

## Using the feature

Open **Daily summary** or the cashier's **Start day** shortcut. Choose the date and enter the physical cash present before that day's transactions; the amount is entered afresh and may vary each day. Zero is valid. The scope is total branch cash, excluding Petty Cash; it is not a separate till/shift balance.

If the count matches the ledger opening, it is confirmed immediately. Otherwise provide an explanation; a different authorized reviewer must approve it or request a recount. Pending/rejected openings block day-end closing. Legacy dates without any opening record can still close. Counts and approvals do not post adjustments, fund the drawer, or alter initial account balances. Use the existing journal/transfer flow to record money introduced or removed.

The recorded opening is a snapshot at submission. Later backdated postings do not rewrite it. Existing day-end expected cash remains ledger-derived and may differ from the physical count; the existing day-end variance workflow still applies. Explicit cash control-account mapping, dated initial balances, legacy close precision, and a unified posting/close lock remain separate accounting remediation work.

## Validation outcome

- Backend tests passed against a fresh isolated PostgreSQL database with owner/runtime roles, including runtime CRUD policy, RLS, audit rollback, concurrent starts, immutable confirmed records, historical movements and unresolved-opening close protection. Go vet passed.
- Frontend: 126 tests passed; type-check, production build and lint passed. Lint retains 305 existing warnings and 42 informational diagnostics; new standalone UI/hooks/helpers have no lint diagnostics.
- Independent read-only code review found no blocking issues.
- Full Docker stack rebuilt. Migration 42 applied; API and daily cash page return HTTP 200 and unauthenticated opening requests return 401.
- Local ignored .env now uses the direct database endpoint for migrations, leaving runtime queries pooled. A session advisory lock abandoned by transaction pooling was cleared only after confirming its holder was idle with no open transaction. Session advisory migration locks require a direct/session-affine endpoint; do not use a transaction pooler for MIGRATION_DATABASE_URL.
- Implementation uses feature/daily-cash-opening and is integrated through a PR targeting develop after required CI checks. The prior AGENTS.md policy edit remains separate from this feature and is preserved locally with a named stash as backup.
