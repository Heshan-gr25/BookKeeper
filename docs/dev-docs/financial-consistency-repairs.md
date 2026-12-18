# Financial consistency repair and clean test run

## Authorized database reset

The user explicitly selected: remove all business financial records while preserving users, tenants, subscriptions, accounts and setup. A full custom-format PostgreSQL backup was written under ignored `backups/` and its archive listing verified before reset. The backend was paused. One database transaction removed financial journal approvals, journals/lines/wrappers, invoices/lines/payments/reversals/requests, supplier bills, bank statements and daily counts/closes. Legacy account opening amounts were zeroed; account definitions, customer/supplier masters, access configuration, subscriptions and immutable audit history were preserved.

After reset: journals, transactions, invoices, bills, daily openings and daily closes were all zero. Preserved counts: 17 users, 9 tenants, 8 accounts, 3 subscriptions. Tests write only to a labelled disposable PostgreSQL instance, not the reset business database. No test sales or funding amounts are inserted into business records.

## Audit disposition

This supersedes the baseline findings in `audits/2026-12-18-transactions/README.md` for the repaired paths.

- **F01–F04, F19:** supplier bills have linked accrual journals; payments have separately identified, tenant-scoped payment requests. Configuration is required, money uses decimal, actor identity comes from authentication, policy/period/cash-day controls are shared with journals, and amounts settle only on posting. Pending amounts reserve available balance; cancellation releases them; reversal restores payable exposure. Explicit payment request IDs make network retries idempotent. Accruals cannot be independently reversed and leave an unexplained payable document. Older unlinked bills require reconciliation before paying; no inferred financial links are fabricated.
- **F05, F20:** customer receipt reversals settle the subsidiary ledger atomically with posting. AR aging subtracts dated reversal events. Effective reverse-only permission is accepted consistently. Posted journal history is immutable.
- **F06:** legacy account opening fields are included once in cumulative TB/BS/account balances with natural debit/credit signs. Period activity remains posted lines only. Missing offsetting opening balances remain visible as an unbalanced report; no equity entry is invented. New business funding uses the balanced journal workflow. This supports existing installation data without double counting current-period receipts.
- **F07–F09:** reconciliation uses posted bank-account journal movements across all originating books, including journals without transaction wrappers. Stable line identity selects an account movement; legacy transaction/journal IDs remain accepted when unambiguous. Exact signed amounts must match. An advisory lock and partial unique constraint prevent duplicate concurrent matches. Multiple bank legs can be selected independently. Migration 048 preserves valid legacy matches and marks invalid/duplicate matches unmatched for review.
- **F10:** CSV parsing supports quoted commas, escaped quotes and multiline fields. Dates and monetary strings are strict; an invalid row rejects import with record diagnostics instead of silently skipping or rounding. Preview remains available before import.
- **F11–F16, F21–F22:** statements use party IDs and server-scoped filters, fetch every page, distinguish errors/loading from empty data and use the same status-aware exact balance for screen/CSV/print. Bill changes invalidate the financial query family. Dashboard invoice totals come from a server aggregate rather than a paginated list. Activity kind comes from posted account semantics rather than reference text. AR aggregate and report arithmetic retain exact decimals.
- **F17–F18:** monetary book purpose is stored on accounts, inferred at creation/backfill, and preserved on rename. Classifying a previously unclassified account is only inferred before it has posted history. Cash controls, books and bank reconciliation use this stable purpose. Governance policies and daily closing RLS fail closed without tenant context, while explicitly authorized system jobs use identity transactions.

## Cash Book presentation

One compact summary shows the chosen day's opening, receipts, payments and expected cash. The duplicate monthly ledger card row is removed from Cash Book; other books retain their accounting summaries. A difference between physical cash and the ledger is a small expandable `Review cash difference` action with neutral styling. It remains accessible until resolved, without occupying a full yellow banner or disappearing as a transient toast.

Design tokens remain the workspace ink `#16261e`, muted `#61756a`, green `#056b4b`, mint `#edf7f1`, white and border `#e4ebe7`. Existing font, shared controls, modest corner radii and left alignment are retained. No global CSS or extra card animation was introduced. This keeps the operational count distinct from ledger money without repeating two sets of large cards.

## Deliberate financial interpretations

- Gross cash-flow figures are labelled as account receipts/payments: an internal transfer contributes one debit and one credit but has zero net consolidated movement. They are not labelled external trading income or expenses.
- Existing invoice cancellation remains retrospective voiding at the invoice accounting date. No new cancellation-event accounting policy is silently introduced. A future change to event-dated cancellation requires a separately agreed product/accounting contract.
- Legacy account opening fields are initial balances, not new revenue. Legacy unmatched reconciliation or unlinked supplier accrual records need explicit review; migrations do not guess financial facts.

## Regression verification

Backend tests cover supplier partial payment, unique references, payer attribution, retry idempotence, pending settlement/reservations, missing configuration, day locks, reversal settlement, exact matching, journal-only bank movement, concurrent duplicate matching, stable book membership after rename, opening consistency, no-context runtime RLS, whole-population dashboard totals and same-name party isolation. Existing cross-book tests cover Cash/Petty/Bank/Sales movements and day snapshots.

Frontend tests cover pagination completion and failed later pages, exact financial display helpers, CSV quoting/validation, date defaults, transaction account defaults and existing workflows. Fresh migration validation applies all migrations through 049 with separate owner and runtime roles. Full backend tests/vet, frontend tests/type checking/lint, production build and container health are required before integration. Final read-only verification found newer business activity after the reset: seven posted journals and one opening count, with no invoices, bills or closes. Those newer records were preserved. Account definitions had increased from eight to eleven, while users, tenants and subscriptions remained 17, 9 and 3. Regression tests use only the separate disposable database.
