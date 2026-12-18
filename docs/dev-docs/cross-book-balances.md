# Cross-book balance consistency

## Evidence and scope

The posted entries inspected during investigation were balanced: C2P debited Petty cash and credited Cash on hand by 1000, and SI2C debited Cash on hand and credited Sales income by 2000. Both had accounting date 2026-12-17. The daily drawer shown in the screenshot was for 2026-12-18. Posted records are preserved; an incorrect historical accounting date requires an authorized correction rather than a direct rewrite.

The existing cash-flow query grouped all monetary asset lines by originating book. This made a transfer show both an inflow and an outflow within Petty Cash, with no corresponding cash reduction. The dashboard separately inferred inflow/outflow from reference text, treating a petty cash top-up as an expense. New forms defaulted to the UTC date, which was the previous date during early Colombo business hours.

## Revised behavior

- Cash, Petty Cash and Bank totals follow the affected monetary asset accounts across every originating book. They include posted journal entries and reversals. Each book returns period opening, inflows, outflows and closing accounting balance. Future entries and drafts are excluded from totals.
- The register is one row per journal, with or without a transaction wrapper. Legacy duplicate wrappers do not multiply amounts. A transfer is visible in each affected register, retaining the originating book in `Recorded in`. Cash sales appear in both the cash and sales registers as views of the same journal, not duplicate postings. Scoped debit and credit amounts show the actual effect on the selected register.
- Daily drawer cash remains date-specific. Earlier posted activity belongs in accounting balances; it must not be added again to a new physical morning count. Cash Book shows daily drawer figures separately from its cumulative accounting balance.
- The accountant dashboard uses trial balance for posted account balances and P&L for income/expense totals and chart periods. Transfers are not income or expenses. Number conversion is limited to chart geometry; financial labels use exact decimal strings.
- New transactions, journals, bank reconciliation and reversal defaults use the Colombo business date.
- Cash day controls apply to the cash legs of every journal, regardless of originating book, at creation and posting. A day cannot close with unresolved cash drafts, approvals or approved-but-unposted entries. Post or cancel them first. Pending-review and closed cash days reject further cash movements.

Monetary account classification currently follows existing account naming conventions, with Petty Cash and Bank taking priority over the general cash name. This avoids counting `Cash at bank` as drawer cash. A future explicit account-purpose field would remove the naming dependency; it is outside this compatibility fix.

## Verification

An isolated PostgreSQL regression fixture covers cash sales, cash/petty/bank transfers, expenses, prior balances, future entries, drafts, journal-only register rows, duplicate wrappers, scoped debit/credit values and closed-day controls. Full backend tests and vet, frontend tests/type checking, and Docker build/health checks must pass before integration.

## Combined opening funding review

Migration 045 links an optional funding journal to a daily opening with a tenant-scoped foreign key. Saving an opening and its funding draft is atomic and audited; a repeated save cannot create another funding journal. Only effective journal writers can request new funding. Recorded cash remains a count-only path.

The combined form accepts the unrecorded funding amount separately from the physical drawer count and uses an explicit accounting date on or before that count's date. This supports partial funding and avoids silently backdating every transfer. Same-day linked funding is included in the ledger and cash-flow reports but excluded from operational movements because it is already included in the morning count. The opening response exposes the actual accounting cash balance for reconciliation. A standalone funding draft page remains available when an opening was saved previously.

Regression tests verify atomic failure, duplicate prevention, effective source permissions, partial transfers, explicit dates, and that posting linked funding updates accounting cash without adding to the drawer twice.

## Opening funding posting and review

Opening funding is a completed operation, so Save posts the balanced accounting entry immediately when the actor has journal posting permission and existing branch/governance rules permit it. If policy or permissions require review, Save submits the entry to the approval queue automatically. No completed opening is left as a draft. This supersedes draft-only guidance above; explicit manual journal drafts remain available for unfinished work.

Posting/submission, drawer opening, linked journal and CREATE/POST or SUBMIT audit events are atomic. Permission comes from the authenticated context, never the request body. Existing locks, monetary thresholds and approval settings remain enforced. The API exposes the current linked journal state so the popup reports posted versus awaiting approval accurately. Linked opening funding continues to be excluded from daily receipts to avoid counting it twice. The standalone funding draft page remains available for an existing saved opening, which cannot be overwritten.

Final validation: full backend tests against the isolated PostgreSQL owner/runtime roles and Go vet passed. All 152 frontend tests and TypeScript passed. Prior infrastructure failures were caused by Docker stopping, and were rerun after recovery. Production Docker rebuild and service smoke verification follow.

Production validation completed: full Docker rebuild passed, backend and Redis are healthy, and all four book routes, journals and daily summary return HTTP 200. Read-only verification of the existing ledger found net posted Cash on hand +1000, Petty cash +1000, and Sales income credit 2000 from C2P/SI2C, both still dated 2026-12-17. No posted journal amounts or dates were modified. Browser visual verification remains unavailable.
