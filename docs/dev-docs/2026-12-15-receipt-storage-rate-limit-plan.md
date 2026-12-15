# Receipt Storage and Rate-Limit Safeguards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore receipt-write safety guarantees and tell rate-limited clients when to retry.

**Architecture:** Extend the existing filesystem-backed `LocalReceiptStore` without changing
its interface, defaults, or filename validation. Keep the existing per-route fixed-window
limiter and add `Retry-After` alongside its current rate-limit headers.

**Tech Stack:** Go, `net/http`, filesystem APIs, Go standard-library tests.

**Spec:** `docs/dev-docs/2026-12-15-receipt-storage-rate-limit-design.md`

## Global Constraints

- Preserve the current `ReceiptStore` interface, local defaults, and filename sanitization.
- Preserve fixed-window rate limits keyed by route and client IP.
- Put backend tests under `backend/tests/`.
- Add no dependencies, migrations, or new rate-limit storage backends.

## Review Focus

- A pre-cancelled or mid-copy context must not leave a receipt file — Task 1 tests both.
- A repeated receipt filename must fail without replacing the existing file — Task 1 collision test.
- A source read error must remove the incomplete file and return the error — Task 1 failure test.
- Open must return a cancelled context error before touching storage — Task 1 cancellation test.
- A rejected request must include a positive `Retry-After` value and retain existing headers — Task 2 test.

---

### Task 1: Make receipt writes cancellation-aware and collision-safe with failure cleanup

**Files:**
- Modify: `backend/internal/storage/receipt_store.go`
- Create: `backend/tests/storage/receipt_store_test.go`

**Interfaces:**
- Consumes: `ReceiptStore.Save(ctx context.Context, filename string, r io.Reader)` and
  `ReceiptStore.Open(ctx context.Context, filename string)`.
- Produces: the same public interface; saves use exclusive-create to prevent collisions and
  clean up incomplete files after failures. This is collision-safe, not atomic publication.

- [x] **Step 1: Add focused failing tests** for existing-name collision, partial-file cleanup
  after a reader error, pre-cancelled `Save`, cancellation during a copy, and cancelled `Open`.
- [x] **Step 2: Run `go test ./tests/storage -run 'TestSave|TestOpen' -count=1`** and confirm
  the new safety assertions fail against the current implementation.
- [x] **Step 3: Update `LocalReceiptStore.Save`** to check context, create with
  `os.OpenFile` using `O_CREATE|O_EXCL` and mode `0o640`, create directories with mode `0o750`,
  check context during copying, and remove incomplete files on copy or close errors.
  Update `Open` to return a cancelled context error before opening the file.
- [x] **Step 4: Add a Unix-only permission assertion** for mode `0o640`; skip it on Windows,
  where filesystem permission bits are not enforced equivalently.
- [x] **Step 5: Run `go test ./tests/storage -count=1`** and confirm all storage tests pass.

### Task 2: Add retry guidance to rate-limit responses

**Files:**
- Modify: `backend/internal/middleware/ratelimit.go`
- Test: `backend/tests/middleware/scalability_test.go`

**Interfaces:**
- Consumes: `RateLimitStore.Allow(key, limit, window) (allowed, remaining, resetAt)`.
- Produces: unchanged middleware contract and existing `X-RateLimit-*` headers, plus
  `Retry-After` in seconds on HTTP 429 responses.

- [x] **Step 1: Extend `TestRateLimitBlocksAfterLimit`** to assert `Retry-After` is a
  positive integer on the rejected request.
- [x] **Step 2: Run `go test ./tests/middleware -run TestRateLimitBlocksAfterLimit -count=1`**
  and confirm the new header assertion fails.
- [x] **Step 3: Set `Retry-After`** from the bucket reset time, rounding up and using at
  least one second; do not alter the current fixed-window or route/IP key behavior.
- [x] **Step 4: Run `go test ./tests/middleware -count=1`** and confirm all middleware tests pass.

### Final verification

- [x] Run `go test -count=1 ./tests/...` and `go vet ./...` from `backend/`.
- [x] Run `git diff --check` and verify only the design, plan, storage, and middleware test/code files changed.
- [x] Commit the verified changes on a scoped branch, push it, then fast-forward and push `develop`.
