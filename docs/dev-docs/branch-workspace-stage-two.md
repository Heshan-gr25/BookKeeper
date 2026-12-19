# Branch workspace · Stage 2

Stage 2 continues from local commit `852fd43`. The Stage 1 handoff groups the later stages together. This pass covers journal entries, the journal draft form, approval requests and the chart of accounts. Receivables and reporting remain for Stage 3.

## What changed

- The lists use labelled mobile records and desktop tables. Both presentations use the same cell renderers and action handlers. Amounts use the existing branch formatter and decimal comparator. Journal and account sorting covers the server page. Approval table sorting covers the filtered requests loaded in the browser.
- Journal reference and description search and account code and name search use the existing endpoints after 300 ms. Changing status or clearing filters resets the server offset. The journal form exposes line-specific accessible names, narrower layouts, lookup failures and the existing 200-account limit.
- The accounts endpoint handles active and inactive status. It ignores chart types sent as status. The type control now filters the displayed page only. The total remains the server count before that filter. Opening balances retain their original label.
- Approval search, status and paging operate on returned approval requests. Counts describe those requests only. Managers see branch selection guidance, and journal inspection has a compact line breakdown and retry feedback. No action, eligibility rule or state transition was added.

## Pending after Stage 3

Run comprehensive financial integration tests on isolated, seeded non-production data. These checks remain open even when browser fixtures pass.

1. Resolve the active seeded subscription returning HTTP 404 from the current subscription endpoint and HTTP 402 on draft creation. Verify active, expired, missing and feature-restricted states before relying on write tests. Preserve read-only restrictions.
2. Cashiers and salespersons could read their assigned books but received HTTP 403 for accounts. Obtain an approved account-selection contract before enabling any additional access. Check tenant and branch isolation, role-specific books and denied requests.
3. Verify actual transaction and journal creation, persisted amounts after reload, navigation, duplicate prevention and rejection recovery. Check balanced lines, server validation, submit, maker-checker restrictions, approval, rejection, resubmission, cancellation, posting and reversal. Confirm only posted entries affect ledger balances. Resolve the relationship between rejected requests and journal draft state before changing workflow text or controls.
4. Reconcile reported journal amounts with posted records. Confirm period boundaries and investigate identical expense figures across populated and empty periods. Verify available cash, outstanding invoices, closing balances and reconciliation scope against authoritative data. Current balances, directional cash flow, unreconciled counts, approval badges and new reconciliation actions remain deferred.
5. Check branch switching, account lookup scope and large charts of accounts. Global type filtering needs server support. Verify with real devices, screen readers and native browser zoom. The shared breadcrumb truncation identified during Stage 1 remains outside these page changes.

## Local verification

- TypeScript passed. Vitest passed 102 tests. Biome reported 258 warnings and 42 informational diagnostics, with no errors. The production build and local Docker rebuild passed.
- Chromium fixtures exercised the four pages at widths of 320, 360, 375, 390, 414, 768, 844, 1024, 1280, 1440 and 1920 pixels. The 844 px viewport used landscape height. Long account names wrap within the dropdown. The final checks detected no page or visible form overflow. Simulated CSS zoom at 200% passed.
- Tested journal search and status, clearing filters, pagination, adding and removing draft lines, account status and type filtering, decimal sorting, the account dialog, approval search and inspection, expired and unauthorized views, and error recovery. No financial writes were sent by the Stage 2 browser tests.
- Stage 1 dashboard and transaction smoke tests used fixtures, including a simulated successful save for navigation. These checks do not verify persistence or backend authorization.
