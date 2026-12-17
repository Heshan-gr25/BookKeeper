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
