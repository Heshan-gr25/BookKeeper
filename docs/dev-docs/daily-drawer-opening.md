# Daily drawer opening correction

The owner clarified that staff enter a varying amount of cash already owned by the business into the drawer each morning. It is an operational daily starting amount, not an accounting adjustment or discrepancy requiring approval.

Implementation contract:
- Save new openings immediately as confirmed, with optional notes and an atomic CREATE audit. Preserve existing approved/pending records and their original audit history. Non-rejected legacy records also supply that date's opening without another approval.
- Drawer expected cash = that date's recorded starting cash + posted cash receipts - posted cash payments on the date. If there is no recorded opening, retain the legacy ledger-derived starting balance for compatibility and label that fallback clearly. A day's recorded amount never accumulates into another day's ledger.
- Retain day-end physical-count variance and review controls. Closed-day snapshots are not rewritten. Pending invoice receipts still block closing.
- Dashboard shows a distinct daily cash drawer balance for branch cash users, including accountants. Account balances remain separately labelled; never add the daily opening again to GL assets or income.
- Use exact decimal daily metrics and Sri Lanka dates; tenant/date uniqueness, tenant RLS, immutable saved openings, read-only subscriptions and atomic audit writes remain enforced. No posted journal or initial account balance is changed by saving an opening.
- Migration removes the old mandatory variance-note constraint so a varying starting amount can save without explanation. Existing legacy review API remains for compatibility, but the UI no longer asks for routine opening approval.

Validation: exercise opening 5000 against ledger 0, no approval/no notes, same-day receipts/payments, no repeated carry-forward, legacy pending/confirmed records, immutable closed snapshots, audit rollback, cross-tenant access and decimal cents. Run backend tests/vet, frontend tests/type-check/build and full Docker rebuild.

Outcome: backend tests passed against isolated PostgreSQL with owner/runtime roles; Go vet passed. All 140 frontend tests, type-check and production builds passed. Targeted lint reports the daily-close page's existing warnings and an unused compatibility parameter in the opening hook. The dashboard and daily summary share the authoritative daily-close summary, with broad query invalidation after saving an opening. Saved day-end records retain their original snapshots; no old journal, opening count, approval history or close row is rewritten.

Operational scope remains branch-wide cash, excluding Petty Cash. Bank balances and GL reports do not receive the daily float. Cash movements still use the existing cash-account identification rules, and only posted movements affect the drawer. After closing, the displayed expected amount uses the saved close snapshot. Existing ledger-only dates retain their compatibility fallback.

Implementation is local on `fix/daily-drawer-opening`, pending commit/push authorization.

## Cash Book and dashboard presentation

The Cash Book now shows a dated daily balance (opening cash, posted receipts, posted payments, expected drawer cash), using the same React Query hook and response as Daily Summary and the dashboard. This replaces the cash register's monthly movement cards; other books retain their existing monthly summaries. Transaction search/status filters do not change the daily balance. Historical closing snapshots remain intact.

The dashboard's drawer is a daily metric, not an extra account. Remove its duplicate account-list row; label the existing account list as accounting opening balances. Saving a physical opening remains a count and does not insert a receipt or change the general ledger. Loading/error copy must not claim that no opening exists before data is available.

## Opening source modal (December 18 update)

The owner requested a compact source-selection popup and confirmed that new funding must create an accounting entry. This supersedes the earlier count-only flow for **new funding**, while retaining count-only behavior for cash already recorded.

- Enter opening cash opens the shared BranchDialog with source, amount and optional handover note. Source choices are recorded business cash, initial business cash (equity), or a bank/cash transfer. Select accounts only when multiple eligible accounts exist. Journal-write permission is required for new funding; existing opening permissions still allow an already-recorded count.
- New funds save a balanced journal **draft** and confirmed drawer opening atomically in the tenant transaction, including both audit events and a persisted funding journal link. Review/approval/posting controls remain unchanged. The draft is dated the preceding day because the transfer has already happened before this morning's count; otherwise posting it would double-count it as a receipt on the opening date. Existing period locks apply and can reject that prior date.
- Existing recorded cash creates no journal. Never select new funds for cash already entered in accounts or another journal. Tenant/date locking and uniqueness reject duplicate saves and retries. Invalid/inactive/foreign accounts and closed dates cannot create funding.
- The full cash-funding form is retired; its URL redirects to the opening section of Daily Summary. Existing saved counts and posted journals are retained: removing the page does not establish that any historical record is incorrect. Posted corrections continue to require reversals.

Validation: backend tests with isolated PostgreSQL owner/runtime roles and Go vet passed; frontend type-check, 148 tests and production build passed. The existing local stack was rebuilt with the active workspace changes preserved; migration 045 applied and backend/web health endpoints returned HTTP 200. Browser interaction was interrupted by detected user input, so popup interaction was not manually completed. No existing opening or journal records were deleted.

The combined opening form supports already-recorded cash, initial business cash against equity, and a transfer from another monetary asset account. New funding requires journal access and creates an audited draft, not an automatic ledger posting. Choose the actual funding amount and accounting date; linked funding already counted at opening is excluded from that day's operational receipts. See `cross-book-balances.md` for the reviewed contract and migration 045. Existing saved openings can use the standalone Record business cash workflow.

## Opening funding posting and review

Opening funding is a completed operation, so Save posts the balanced accounting entry immediately when the actor has journal posting permission and existing branch/governance rules permit it. If policy or permissions require review, Save submits the entry to the approval queue automatically. No completed opening is left as a draft. This supersedes draft-only guidance above; explicit manual journal drafts remain available for unfinished work.

Posting/submission, drawer opening, linked journal and CREATE/POST or SUBMIT audit events are atomic. Permission comes from the authenticated context, never the request body. Existing locks, monetary thresholds and approval settings remain enforced. The API exposes the current linked journal state so the popup reports posted versus awaiting approval accurately. Linked opening funding continues to be excluded from daily receipts to avoid counting it twice. The obsolete full cash-funding page redirects to the opening section.
