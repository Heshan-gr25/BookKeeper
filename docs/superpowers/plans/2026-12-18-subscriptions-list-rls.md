# Subscription List RLS Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore cross-tenant subscriptions listing for platform admins without weakening tenant RLS.

**Architecture:** Keep the existing platform-admin route permission check. Execute the subscriptions summary query in the repository through `database.DB.BeginIdentityTx`, the established explicit RLS identity-access mechanism.

**Tech Stack:** Go, pgx, PostgreSQL RLS; repository integration tests under `backend/tests/repository`.

**Spec:** `docs/superpowers/specs/2026-12-18-subscriptions-list-rls-design.md`

## Global Constraints

- Keep the existing route permission gate and RLS policies unchanged.
- Preserve the current query columns, ordering, and response fields.
- Normalize a nullable tenant domain to an empty string for the API's string-valued field.
- Use the repository's `BeginIdentityTx` cross-tenant pattern.
- Backend test files belong in `backend/tests/`.

## Review Focus

- RLS denies cross-tenant rows when no identity context is set; test that the repository list can still see an inserted firm and subscription.
- A superuser or BYPASSRLS test role cannot prove the identity-access path; skip that environment and verify a regular pool query cannot see the fixture.
- A firm may have a NULL domain; test that listing it succeeds with the API's empty-string domain value.
- Errors during query or row scanning must be returned and must not be hidden by a success-shaped empty list.

---

### Task 1: Run the platform subscription listing with identity access

**Files:**
- Modify: `backend/internal/repository/subscription_repo.go`
- Create: `backend/tests/repository/subscription_list_identity_test.go`

**Interfaces:**
- Consumes: `(*database.DB).BeginIdentityTx(ctx) (pgx.Tx, error)`
- Preserves: `(*SubscriptionRepository).ListAllFirmSubscriptions(ctx) ([]*models.AdminSubscriptionSummary, error)`

- [ ] **Step 1: Write the failing integration regression test**

Add `TestListAllFirmSubscriptionsUsesIdentityAccess` in `backend/tests/repository/subscription_list_identity_test.go`. Follow the `TEST_DATABASE_URL` and migration setup in `subscription_audit_atomic_test.go`. Insert a unique firm tenant with a NULL domain and a subscription, call `ListAllFirmSubscriptions`, and assert the result includes that tenant and subscription with an empty-string domain. Clean up the fixtures.

- [ ] **Step 2: Run the regression test and confirm it fails**

Run from `backend`: `go test ./tests/repository -run '^TestListAllFirmSubscriptionsUsesIdentityAccess$' -count=1`

Expected: with a test database URL and forced RLS, the current pool query cannot see the cross-tenant fixture; without `TEST_DATABASE_URL`, the test skips as existing integration tests do.

- [ ] **Step 3: Move the listing query into an identity-access transaction**

In `ListAllFirmSubscriptions`, begin a transaction with `r.db.BeginIdentityTx(ctx)`, execute the existing SQL through that transaction, and use `COALESCE(t.domain, '')` to preserve the string field for legacy NULL values. Retain the current scan and error handling, close the rows, and commit on success. Keep rollback deferred for every early-return path.

- [ ] **Step 4: Run the regression test**

Run from `backend`: `go test ./tests/repository -run '^TestListAllFirmSubscriptionsUsesIdentityAccess$' -count=1`

Expected: PASS with `TEST_DATABASE_URL` configured.

- [ ] **Step 5: Run repository tests**

Run from `backend`: `go test ./tests/repository/...`

Expected: PASS; integration tests requiring an unset `TEST_DATABASE_URL` may skip.
