# Admin Overview Actionability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Product Owner overview accurate and actionable, and prevent its recurring notification queries from reusing a stale access token after refresh.

**Architecture:** Keep authentication refresh policy and API contracts unchanged. Resolve the latest scoped in-memory token only when recurring notification and pinned-announcement queries execute. Use the existing admin subscription summaries to distinguish upcoming active renewals from attention statuses, and render explicit loading/error states in the overview.

**Tech Stack:** Next.js, React, TypeScript, TanStack Query, Vitest, Tailwind CSS.

**Spec:** `docs/dev-docs/2026-12-18-admin-overview-actionability-design.md`

## Global Constraints

- Use TanStack Query hooks in `web/hooks/use-*-queries.ts` with structured query keys and mutation invalidation instead of manual `useEffect` + `useState` fetches.
- Tests: always place frontend test files in `web/tests/`, never alongside source files.
- Preserve `authScope` (`"workspace"` or `"admin"`) on protected requests and keep generic API token behavior unchanged.
- Reuse existing subscription summary data; do not introduce a backend endpoint or change the API response.
- After frontend changes, rebuild and restart the local stack with `docker compose --profile full up -d --build` and verify services using `docker compose --profile full ps`.

## Review Focus

- A stale fallback token must not override a rotated token for the same scope; test latest-token preference and scope isolation in `web/tests/api-http.test.ts`.
- Missing or invalid period-end dates must not count as upcoming renewals; test null, invalid, and past dates in `web/tests/admin-overview.test.ts`.
- Only active subscriptions ending after now and within 30 days count as upcoming; test dates at and outside both boundaries in `web/tests/admin-overview.test.ts`.
- Attention statuses (`past_due`, `expired`, `suspended`, `unassigned`) must not be counted as upcoming; test the separate attention count in `web/tests/admin-overview.test.ts`.
- Loading and failed overview queries must not look like successful empty results; verify placeholder and retry/error output with controlled browser API failures.

---

### Task 1: Keep Recurring Auth Requests Current

**Files:**
- Modify: `web/lib/api/tokens.ts`
- Modify: `web/components/ui/notification-bell.tsx`
- Modify: `web/hooks/use-announcement-queries.ts`
- Test: `web/tests/api-http.test.ts`

**Interfaces:**
- Produces: `getCurrentAccessToken(scope: AuthScope, fallback: string): string`
- Uses: existing `getTokensForScope(scope)` in `web/lib/api/tokens.ts`.

- [ ] **Step 1: Add failing tests for current scoped-token selection**

  In `web/tests/api-http.test.ts`, verify that `getCurrentAccessToken` returns a newer stored token instead of a stale fallback, uses the fallback when the selected scope has no stored token, and does not cross between admin and workspace scopes.

- [ ] **Step 2: Run the focused test and confirm it fails**

  Run: `pnpm --dir web exec vitest run tests/api-http.test.ts`
  Expected: FAIL because `getCurrentAccessToken` is not implemented.

- [ ] **Step 3: Implement scoped current-token lookup**

  Add `getCurrentAccessToken(scope: AuthScope, fallback: string): string` to `web/lib/api/tokens.ts`, returning the stored token for that scope when present and otherwise the supplied fallback.

- [ ] **Step 4: Resolve the token inside both recurring query functions**

  Update the notification query in `web/components/ui/notification-bell.tsx` and the pinned-announcement query in `web/hooks/use-announcement-queries.ts` to call `getCurrentAccessToken` when each query executes. Leave mutation calls and generic API token precedence unchanged.

- [ ] **Step 5: Run the focused auth tests**

  Run: `pnpm --dir web exec vitest run tests/api-http.test.ts`
  Expected: PASS, including scoped token rotation and fallback assertions.

### Task 2: Make the Overview Accurate and Actionable

**Files:**
- Modify: `web/hooks/use-admin-queries.ts`
- Modify: `web/components/admin/admin-overview-panel.tsx`
- Modify: `web/components/admin/admin-types.ts`
- Test: `web/tests/admin-overview.test.ts`

**Interfaces:**
- Produces: `useAdminSubscriptions(accessToken: string | null)`, keyed by `adminKeys.subscriptions()`.
- Produces: `getSubscriptionOverview(subscriptions: AdminSubscriptionSummary[], now?: Date)`, returning `{ upcoming: AdminSubscriptionSummary[]; needsAttentionCount: number }`.
- Uses: existing `adminListSubscriptions` and `AdminSubscriptionSummary` from `web/lib/api/admin.ts` and `web/lib/api/types.ts`.

- [ ] **Step 1: Add failing subscription-classification tests**

  In `web/tests/admin-overview.test.ts`, verify that active subscriptions ending after `now` and no later than 30 days are upcoming; expired, non-active, missing/invalid date, and later-than-30-day rows are not upcoming. Verify that `past_due`, `expired`, `suspended`, and `unassigned` are counted as needing attention.

- [ ] **Step 2: Run the focused test and confirm it fails**

  Run: `pnpm --dir web exec vitest run tests/admin-overview.test.ts`
  Expected: FAIL because `getSubscriptionOverview` is not implemented.

- [ ] **Step 3: Implement the subscription query and classification**

  Add the shared subscriptions query key and `useAdminSubscriptions` hook in `web/hooks/use-admin-queries.ts`. Implement `getSubscriptionOverview` in `web/components/admin/admin-types.ts`, sorting upcoming rows by nearest end date and keeping the four attention statuses separate.

- [ ] **Step 4: Render actionable metrics and renewal rows**

  In `web/components/admin/admin-overview-panel.tsx`, use the admin subscription summaries; add the separate “Needs attention” metric; link firm, user, renewal, and attention metrics to Admin management pages; and show each upcoming renewal’s firm name/domain, plan, amount, end date, and manage link.

- [ ] **Step 5: Add explicit loading and retryable error states**

  Show placeholders while overview queries load. For failed firms/users queries,
  show an unavailable value and a retry action; show the existing `LoadError`
  retry state for failed audit and subscription panels. Ensure metric errors do
  not display zero counts. Show “No events” or “No renewals” only after a
  successful empty response.

- [ ] **Step 6: Verify overview loading and error states in the browser**

  Use controlled API failures and verify pending requests do not show zero counts
  or successful empty-state text. After retries fail, confirm unavailable values,
  retry actions, and no false “No renewals” or “No events” messages. Remove the
  test route and confirm normal data loads again. This replaces component-render
  tests because the repository does not currently have a React component-test
  harness.

- [ ] **Step 7: Run focused overview classification tests**

  Run: `pnpm --dir web exec vitest run tests/admin-overview.test.ts`
  Expected: PASS for renewal-window boundaries, invalid dates, and attention
  status classification.

### Task 3: Verify the Admin Overview

**Files:**
- Verify: files listed in Tasks 1 and 2.

- [ ] **Step 1: Run targeted tests, type-check, and lint**

  Run:
  - `pnpm --dir web exec vitest run tests/api-http.test.ts tests/admin-overview.test.ts`
  - `pnpm --dir web type-check`
  - `pnpm --dir web lint`

  Expected: all tests and checks pass.

- [ ] **Step 2: Rebuild the local stack and verify services**

  Run: `docker compose --profile full up -d --build`
  Then run: `docker compose --profile full ps`
  Expected: rebuilt web and dependent services are running and healthy.

- [ ] **Step 3: Verify the rendered Admin overview**

  Check `/admin` for loading/error states, navigable metrics, separate renewal/attention counts, and firm-identifiable renewal rows. Confirm recurring notification and pinned-announcement requests use the latest scoped token after refresh.
