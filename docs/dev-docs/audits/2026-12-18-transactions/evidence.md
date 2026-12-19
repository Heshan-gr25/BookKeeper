# Isolated verification evidence

Audit baseline `5f80b0b`, 2026-12-18. Probes used only the labelled `bookkeeper-crossbook-tests` PostgreSQL container, database `bookkeeper_crossbook_final`. No live accounting records were written. Fixtures use unique tenants. Existing owner/runtime roles were reused. The normal CI suite passed before the checkpoint merge; these probes deliberately exercise behavior the suite did not cover.

## Financial probes

`proof-probes.go.txt` is an archived executable Go test harness in package repository_test. It is intentionally outside the normal test suite: it asserts **observed defects**, not acceptable regression behavior. To reproduce on an isolated migrated database, copy it temporarily to `backend/tests/repository/audit_probes_test.go`, configure TEST_DATABASE_URL for that disposable database, and run `go test -count=1 ./tests/repository -run TestAuditProbe -v` from backend. Remove the temporary copy afterwards. Never run it against business data. It creates fixtures and a temporary bank-match delay trigger, removed on completion.

Observed output on the merged baseline:

| Probe | Observed result |
|---|---|
| Account opening = 5000, no posted lines | Trial-balance debit/credit sums = 0; Cash Book opening and closing = 5000 |
| Pay a normal bill whose accrual is present | Duplicate noncancelled journal reference error; transaction rolls back |
| Existing bill payment requiring approval | `journal approval audit entry is required`; transaction rolls back, not prematurely settled |
| Existing bill with inactive AP account | Bill paid_amount becomes 100; zero payment journals created |
| Payment 100, outgoing threshold 50, cash close pending approval | Payment journal auto-posts |
| Statement amount 1 against incoming bank transaction 2000 | Match succeeds |
| Two statement lines concurrently match the same transaction | Both commits succeed; two matched rows reference one transaction |
| Post customer receipt 100, post its generic reversal | Net bank movement 0; invoice paid_amount remains 100 and status paid |

The concurrency probe adds a test-only BEFORE UPDATE delay to ensure both prechecks run before either commit. It does not change the matching predicate or constraints. The trigger/function are dropped afterwards. This demonstrates the absence of a serialization/uniqueness guard rather than relying on probabilistic timing.

## Runtime RLS boundary probe

Using bookkeeper_app without app.tenant_id in a fresh psql session on the isolated database:

- `SELECT count(*) FROM daily_cash_closes` returned 114 fixture records.
- `SELECT count(*) FROM accounts` returned 0.
- Setting a random nonexistent tenant UUID transaction-locally reduced daily_cash_closes to 0.
- pg_policies confirmed daily_cash_closes and governance_policies permit NULL/empty tenant context. Existing branch_workflow_settings policy remained strict because migration 041 does not replace an existing policy.

This establishes fail-open database isolation on those later tables; it does **not** establish an HTTP data leak. Financial APIs generally use explicit tenant predicates and WithTenantTx, which remain relevant mitigation.

## CSV parser execution

The actual `parseStatementCsv` function was extracted from the current reconciliation page, with only TypeScript annotations removed, and executed locally without import or network calls:

| Input | Actual output |
|---|---|
| `2026-12-18,"Shop, Colombo",REF1,1000.00` | Empty array; valid quoted row silently dropped |
| `2026-12-18,Shop,REF1,"1,000.00"` | Amount `1.00` |
| `2026-12-18,Shop,REF1,100abc` | Amount `100.00` |

No statement file was imported into the application during this audit.

## Source-only verification

Code-path checks also confirmed first-page dashboard invoice aggregation, name-dependent book classification, bank-origin/wrapper reconciliation restrictions, payer identity omission and reverse permission mismatch. Those cases were not exercised in a rendered browser. Low-priority exact-money concerns and consolidated cash-flow semantics are separated from financially reproduced bugs in the main report.

Exact-money boundary checked with the actual Go pattern: ten fmt.Sscanf-parsed values of 9999999999999.99 accumulated in float64 format as 99999999999999.89; the exact total is 99999999999999.90. This corrects an earlier source-review example and establishes a one-cent aggregate discrepancy.
