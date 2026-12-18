# Transaction, book and financial-display audit

Audit date: 2026-12-18. Audited commit: **5f80b0beec57f684513d028f39ef90acf2a8cddc** on develop, after [PR #54](https://github.com/Sahan-gr25/BookKeeper/pull/54). Checkpoint commit `27b2c87` was pushed and merged only after all Backend CI and Frontend CI runs passed. Local develop was fast-forwarded before creating `docs/transaction-ledger-audit`.

**Result:** material defects remain in supplier accounting, receipt reversals, account openings, reconciliation, statements and dashboard aggregation. The cross-book journal fixes do not by themselves make all downstream financial views consistent. Existing automated tests passed for the checkpoint, but did not cover the failures reproduced here.

This is an audit and repair plan, not a claim that these findings are fixed. The review changed no application code or live accounting records. Independent drafting-control edits appeared in the shared worktree during the audit; they were preserved, are outside this baseline, and require their own review. The separate local AGENTS.md edit is also preserved.

## Verified findings and priority

P1: fix before relying on the affected payment/reconciliation/report workflow. P2: correctness or operational reliability. P3: exact-money boundary issue with large aggregates. `Runtime` means a disposable PostgreSQL probe or execution of the actual parser; `Source` means callers, callees, schema and relevant tests were inspected, without a rendered end-to-end reproduction.

| ID | Priority | Verified problem and affected surfaces | Evidence | Required repair |
|---|---|---|---|---|
| F01 | P1 | A normally accrued supplier bill cannot be paid: payment and accrual reuse the same unique journal reference. Partial payments collide too. | Runtime; workspace_repo.go:1451,1584; migration007:87 | Distinct payment document IDs/references and explicit bill linkage. |
| F02 | P1 | Missing/inactive AP, cash account or book can mark an existing bill paid without creating a payment journal. Supplier outstanding differs from ledger cash/AP. | Runtime: paid100, zero journals; workspace_repo.go:1538-1580 | Require valid configuration and atomic journal-linked settlement. Fail rather than silently skipping. |
| F03 | P1 | Bill creation/payment requiring approval fails because the caller passes a nil audit to the approval workflow. The operation rolls back; it does not become a valid pending payment. | Runtime payment; source accrual; workspace_repo.go:1498,1640 | Trusted actor/audit and a complete reserve/post/cancel lifecycle. Do not fix merely by removing the audit check. |
| F04 | P1 | Supplier payment bypasses pending cash-close protection, shared close serialization, period-date checks and outgoing approval policy. | Runtime: payment100 posted with outgoing threshold50 and pending close; workspace_repo.go:1524-1644 | Use shared monetary journal/date/governance workflow, exact decimals and Colombo business date. |
| F05 | P1 | Posting a generic reversal of an invoice receipt reverses cash/AR GL but leaves invoice paid_amount/status settled. Invoice screen, statements, collections and aging can disagree with ledger. | Runtime: receipt+reversal bank net0, invoice paid100; journal_service.go:178; invoice_repo.go:390 | Reversal-aware subsidiary settlement, linked to original receipt, atomic and idempotent. |
| F06 | P1 | Nonzero account opening_balance is included by book/drawer queries but omitted from TB, BS and dashboard posted account balances. | Runtime: opening5000 vs TB0; workspace_repo.go:407,1058,1107 | One dated, balanced opening journal mechanism; reconcile existing opening fields without inventing an equity counterpart or double counting. |
| F07 | P1 | Posted bank legs from Cash/Petty/Sales-origin journals and journal-only entries appear in the Bank register but cannot be bank-reconciled. | Source; workspace_repo.go:1947-1957,2014-2024 | Reconcile eligible posted bank-account movements across origins, not transaction wrappers/originating book. |
| F08 | P1 | Reconciliation accepts a different amount and does not check the signed bank movement against the statement. | Runtime: statement1 matched to bank inflow2000; workspace_repo.go:1997-2040 | Exact signed amount, account and matching-scope validation; explicit model if partial/group matching is allowed. |
| F09 | P1 | Concurrent matches can attach two statement rows to one transaction. | Runtime: two commits; migration034 lacks uniqueness; workspace_repo.go:2026 | Partial unique constraint and serialization, with conflict handling. |
| F10 | P1 | CSV import drops valid quoted descriptions, turns quoted 1,000.00 into1.00, and accepts 100abc as100.00. | Actual parser execution; reconciliation/page.tsx:38-53 | Correct CSV parsing, strict decimal/date validation, import preview and rejected-row diagnostics. |
| F11 | P1 | Customer/supplier statements filter by display name rather than party ID. Selecting one party includes another party with the same name. | Source; statements/page.tsx:66-86 | Stable party IDs end to end; server-side scoped statement query. |
| F12 | P2 | Statements and exports only load the first200 customers/suppliers/documents, ignoring pagination. Older balances disappear. | Source; statements/page.tsx:35-56 | Server aggregate/statement endpoints and proper pagination/export semantics. |
| F13 | P2 | Statement loading or failed requests default to empty arrays and can display zero/All settled instead of unavailable. | Source; statements/page.tsx:59-63,90-106 | Explicit loading/error states, retry, and disable export until data is valid. |
| F14 | P2 | Cancelled/draft invoice balances are zero on screen but CSV calculates total minus paid and exports an outstanding balance. | Source; statements/page.tsx:116,274 | Shared status-aware exact balance model for table, totals, print and export. |
| F15 | P2 | Dashboard outstanding-invoice amount/count totals only the default first50 invoices. | Source; app-dashboard.tsx:176,252-257; pagination.go defaults | Server aggregate endpoint rather than summing a page. |
| F16 | P2 | Bill create/payment only invalidates bills/suppliers caches, leaving accounting reports, drawer summaries and account balances stale. | Source; bills/page.tsx:98-122 | Invalidate affected workspace financial queries consistently; test cross-screen refresh. |
| F17 | P2 | Renaming Cash on hand to Till, or Bank to Settlement, changes historical book membership and closed-day controls without a journal. | Source; workspace_repo.go:420,1107; cashOpeningSummary | Stable configured account purpose/book mapping; migrate existing names explicitly. |
| F18 | P1 (defense in depth) | Later-table RLS permits all rows when app.tenant_id is missing. Runtime role can read other tenants' daily closes unscoped. | Runtime: unscoped114 closes vs scoped0; migration041 | Fail-closed tenant policies, explicit authorized system/identity paths, runtime-role boundary tests. No HTTP cross-tenant exploit established. |
| F19 | P2 | Bill payment journal created_by/posted_by/submitted_by uses bill creator, not authenticated payer. | Source; handler workspace_handler.go:548; service:670; repo:1545,1585 | Thread authenticated actor and required audit through the whole operation. |
| F20 | P2 | journal:reverse-only permission passes UI/router but service demands journal:write. | Source; router reverse route; journal_service.go:183 | Consistent permission contract and tests for effective overrides. |
| F21 | P2 | Dashboard activity still guesses direction/type from descriptions and originating book; petty top-ups can be labelled expenses/outgoing. Ledger KPIs now use correct reports, but activity labels do not. | Source; app-dashboard.tsx:262-275 | API supplies affected-account direction and economic type; classify transfers explicitly. |
| F22 | P3 | AR totals and some statement/report calculations convert exact money to binary floating point. Large totals lose cents. | Deterministic numeric reproduction; workspace_repo.go:2247-2267; reports/page.tsx:466; statements reducers | Decimal arithmetic through calculation/export; Number only for chart geometry. |

See [posting findings](posting-findings.md), [report findings](reports-findings.md), [display findings](display-findings.md), and [runtime evidence](evidence.md) for counterchecks and fuller triggers. The archived [proof harness](proof-probes.go.txt) deliberately demonstrates current failures; it is not a set of acceptance tests and is outside the normal test suite.

## Where financial effects are displayed

| Surface | Authoritative data / filters | Consistency checks and findings |
|---|---|---|
| Transaction form / four books | Transaction input, account defaults, effective permissions; resulting journal | Cross-book posting/account checks reviewed; bill path still separate F01–F04. Monetary purpose depends on names F17. |
| Cash/Petty/Bank/Sales registers | One row per journal, originating book retained, selected-account Dr/Cr, status/search/page | Cross-book visibility works after PR54. A register row is not itself another posting. Journal-only bank rows cannot reconcile F07. |
| Journals / approval queue | Exact balanced lines, state machine, actor permission and governance | Posted immutability and deferred balance guards present. Reversal settlement and permission mismatch F05/F20; bill bypass F03/F04. |
| Daily Summary / Cash Book daily panel | Physical count or accounting fallback + same-date posted cash legs; saved close snapshot | Separate from cumulative account cash; linked funding avoids operational double-counting. Bill posting can bypass close protections F04. Names and stale caches F17/F16. |
| Dashboard account balances | Posted trial-balance lines as of current business date | Nonzero account opening fields omitted F06. |
| Dashboard income/expense chart | Posted P&L by calendar period | Transfers no longer counted as expenses in this chart; legacy activity still wrong F21. Receivables still page-limited F15. |
| Financial reports: TB / BS / P&L | Posted lines, report date/range, natural account signs | Opening-field omission F06; exact-money boundary F22. BS cumulative retained earnings through asOf was checked and is correct. |
| Cash Flow report / monetary book totals | Monetary asset legs across origins, opening field + prior/period movement | Classification F17. Internal transfer gross totals need clearer semantics; net is zero. |
| Customer invoices / payment collections | Invoice state + receipt reservations + posted settlement | Receipt reversal breaks subsidiary/GL agreement F05. |
| Supplier bills / payments | Mutable bill paid_amount and separate legacy journals | F01–F04, F19; configuration failures and policy-dependent paths require redesign. |
| Customer / supplier statements, print, CSV | Client-side lists and name/search filters | Identity F11, completeness F12, error display F13, CSV disagreement F14; upstream subsidiary issues propagate. |
| AR aging and export | Invoice lifecycle + dated invoice payments, grouped exact SQL strings | Generic reversal F05; aggregate precision F22; historical cancellation policy unresolved below. CSV uses server row values. |
| Bank reconciliation / import | Latest statement/transaction selection plus matched transaction FK | Eligibility F07, mismatch F08, race F09, CSV corruption F10. |
| Admin financial-looking metrics | Subscription/platform metrics, not branch GL | Do not mix platform billing/revenue with branch accounting. No branch GL consistency claim made from admin metrics. |

Legacy fake financial dialogs were checked for navigation reachability: normal financial navigation redirects to App Router pages. Unreachable old mocks were not reported as live accounting defects.

## Decisions and limits requiring follow-up

1. **Historical cancellation:** AR aging filters current invoice status for every asOf date. Later cancellation therefore changes earlier aging. Cancellation reversal also uses the original invoice date and may await approval. Decide and document whether this is intended retrospective voiding or should preserve event-dated history; do not silently impose a new accounting policy.
2. **Consolidated cash-flow semantics:** Cash-to-Petty1000 yields gross inflow1000 and gross outflow1000, net0. Those are valid account turnover totals, but misleading if presented as external cash flow. Label turnover or eliminate internal transfers in a consolidated external-flow report.
3. **Dormant invoice reversal repository:** ReversePayment stores reversal rows, but no service/API caller was found. Aging currently does not subtract those rows. Fix when wiring the reachable reversal lifecycle; do not claim this dormant path itself is a current endpoint exploit.
4. **RLS exploit scope:** SQL boundary failure was reproduced; no unauthorized HTTP request or production penetration test was performed. Tenant predicates/wrappers mitigate the reviewed public paths.
5. **Not exhaustive assurance:** Browser visual verification, direct tenant-switch cache leakage, production historical reconciliation, arbitrary multi-line split-transfer UX, hostile direct-SQL journal mutation races, third-party integrations, and load testing remain unverified. A broad source audit plus focused reproductions cannot establish that every possible bug has been found.

## Repair order

1. **Financial mutation consistency:** replace bill accrual/payment duplication with linked, auditable lifecycles; use shared posting/period/day locks and effective permissions; settle receipt reversals atomically. Acceptance: reserve does not settle, post settles once, cancel releases, reversal restores subsidiary and GL, retries are idempotent.
2. **Bank reconciliation:** bank-account journal-leg identity across origins; validate account/signed exact amount; enforce unique matching under concurrency; robust CSV preview/validation. Acceptance: Cash-to-Bank and standalone journals reconcile, mismatches reject, parallel duplicate matches cannot both commit.
3. **Single balance model:** dated balanced opening journals, explicit monetary account purposes, reconciliation of existing opening fields. Acceptance: TB/BS, book balances, dashboard and ledger agree for the same scope/date; renaming cannot alter historical membership or controls.
4. **Financial read models and displays:** server statement/receivable aggregates, stable party IDs, status-aware export/print calculations, loading/errors, and consistent cache invalidation. Acceptance: >200 documents, same-name parties, cancelled invoices and query failures cannot misstate balances.
5. **Boundary hardening:** fail-closed later-table RLS; authenticated payer attribution; permission consistency; exact-decimal totals. Test restricted runtime role with no context and cross-tenant IDs as well as ordinary role overrides.

Each group should be a focused task branch/PR with its own regression tests. Do not repair by directly altering posted entries, adding drawer counts to trial balance, or suppressing differences with display-only adjustments.
